"""Account records and refresh-token rotation, in one append-only JSON file.

Three rules the store exists to enforce, all of them decided elsewhere in the
corpus:

- **Sign-in failures are indistinguishable by reason.** An unknown email and a
  wrong password raise the same error. Telling them apart would let anyone
  enumerate which addresses have accounts, which is a disclosure the login form
  has no need to make.
- **A refresh token is single-use, and reusing one revokes the family.** If a
  token that was already rotated is presented again, the token was stolen
  rather than replayed by a careless client, so every token in that family dies
  and the account's session version is bumped — one write invalidates every
  access token outstanding.
- **The file is replaced, never edited in place.** A process killed mid-write
  leaves the previous complete file, so a failed write cannot leave half a
  account behind.

The store is single-process: one uvicorn worker with an in-process lock. Two
processes appending to the same file would each read the other's committed state
and overwrite it, so the limit is declared here rather than covered with a file
lock nobody has needed.
"""

from __future__ import annotations

import json
import os
import threading
import uuid
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from .errors import (
    AccountError,
    CredentialBusy,
    CredentialNotFound,
    EmailInUse,
    InvalidCredentials,
    SessionRevoked,
)
from .passwords import hash_password, verify_password
from .tokens import issue_access_token, issue_refresh_token, verify_access_token, verify_refresh_token

__all__ = [
    "Account",
    "AccountError",
    "AccountStore",
    "CredentialBusy",
    "CredentialNotFound",
    "EmailInUse",
    "InvalidCredentials",
    "SessionRevoked",
]


@dataclass
class Account:
    """One person, without the secret fields.

    A dataclass because these three values are the whole of the account's public
    shape: the HTTP layer serialises it with `dataclasses.asdict`, so declaring
    it as data removes a hand-written `__init__` and keeps the response contract
    in one place rather than restated per route.
    """

    id: str
    email: str
    session_version: int


class AccountStore:
    def __init__(self, path: Path, signing_key: str) -> None:
        self._path = path
        self._signing_key = signing_key
        self._lock = threading.Lock()

    # -- reading and writing the file -------------------------------------

    def _read(self) -> dict[str, Any]:
        try:
            raw = self._path.read_text(encoding="utf-8")
        except FileNotFoundError:
            return {"users": [], "refresh": []}
        return json.loads(raw) if raw.strip() else {"users": [], "refresh": []}

    def _write(self, data: dict[str, Any]) -> None:
        """Replace the file atomically, so an interrupted write leaves the last
        complete state rather than a truncated one."""

        self._path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self._path.with_name(f".{self._path.name}.{os.getpid()}.tmp")
        temporary.write_text(json.dumps(data, indent=2), encoding="utf-8")
        os.replace(temporary, self._path)

    # -- accounts ----------------------------------------------------------

    def register(self, email: str, password: str) -> tuple[Account, str, str]:
        """Create an account and return it with an access token and a refresh
        token. The password is hashed here and never stored as text."""

        normalised = email.strip().lower()

        with self._lock:
            data = self._read()
            if any(user["email"] == normalised for user in data["users"]):
                raise EmailInUse("That email already has an account.")

            account = Account(id=uuid.uuid4().hex, email=normalised, session_version=0)
            data["users"].append(
                {
                    "id": account.id,
                    "email": account.email,
                    "password": hash_password(password),
                    "session_version": 0,
                }
            )
            self._write(data)

        return (account, *self._issue(account, uuid.uuid4().hex))

    def authenticate(self, email: str, password: str) -> tuple[Account, str, str]:
        """Return the account with an access token and a refresh token.

        An unknown email and a wrong password raise the same `InvalidCredentials`,
        because the difference between them is a list of who has an account.
        """

        normalised = email.strip().lower()

        with self._lock:
            data = self._read()
            record = next((user for user in data["users"] if user["email"] == normalised), None)
            if record is None:
                raise InvalidCredentials("Email or password is incorrect.")

            if not verify_password(password, record["password"]):
                raise InvalidCredentials("Email or password is incorrect.")

            account = self._to_account(record)

            return (account, *self._issue(account, uuid.uuid4().hex))

    def session(self, access_token: str) -> Account:
        """The account an access token names, or `AccountError` naming why not."""

        claims = verify_access_token(access_token, self._signing_key)

        with self._lock:
            record = next((user for user in self._read()["users"] if user["id"] == claims["sub"]), None)

        if record is None:
            raise AccountError("That token names an account that no longer exists.")
        if record["session_version"] != claims["sv"]:
            raise SessionRevoked("The token was issued before this session was revoked.")

        return self._to_account(record)

    # -- tokens ------------------------------------------------------------

    def _issue(self, account: Account, family: str) -> tuple[str, str]:
        return (
            issue_access_token(account.id, self._signing_key, account.session_version),
            issue_refresh_token(account.id, self._signing_key, account.session_version, family),
        )

    def refresh(self, refresh_token: str) -> tuple[str, str]:
        """Rotate a refresh token, returning a new access token and refresh token.

        Presenting a token that was already rotated revokes the family and bumps
        the account's session version, which invalidates the access tokens too.
        """

        claims = verify_refresh_token(refresh_token, self._signing_key)
        presented = claims["jti"]

        with self._lock:
            data = self._read()
            record = next((user for user in data["users"] if user["id"] == claims["sub"]), None)
            if record is None:
                raise AccountError("That token names an account that no longer exists.")
            if record["session_version"] != claims["sv"]:
                raise SessionRevoked("The token was issued before this session was revoked.")

            family = [entry for entry in data["refresh"] if entry["family"] == claims["family"]]
            if any(entry["jti"] == presented for entry in family if entry["used"]):
                # Replay of a rotated token: the family is compromised, so it ends.
                record["session_version"] += 1
                data["refresh"] = [entry for entry in data["refresh"] if entry["family"] != claims["family"]]
                self._write(data)
                raise SessionRevoked("This refresh token was already used, so the session was revoked.")

            account = self._to_account(record)
            data["refresh"].append({"family": claims["family"], "jti": presented, "used": True})
            self._write(data)

        return (
            issue_access_token(account.id, self._signing_key, account.session_version),
            issue_refresh_token(
                account.id, self._signing_key, account.session_version, family=claims["family"]
            ),
        )

    def revoke(self, refresh_token: str) -> None:
        """End the session a refresh token belongs to, on the server.

        Signing out has to work without the client's cooperation: a token the
        browser kept is still a token the server would honour, so the family is
        dropped and the session version is bumped — the same two writes the
        replay branch makes when a token is stolen.
        """

        claims = verify_refresh_token(refresh_token, self._signing_key)

        with self._lock:
            data = self._read()
            record = next((user for user in data["users"] if user["id"] == claims["sub"]), None)
            if record is not None and record["session_version"] == claims["sv"]:
                record["session_version"] += 1
                data["refresh"] = [entry for entry in data["refresh"] if entry["family"] != claims["family"]]
                self._write(data)

    # -- passkeys -----------------------------------------------------------

    def add_passkey(self, account_id: str, credential: dict[str, Any]) -> None:
        """Attach a verified credential to an account.

        The credential is stored after the ceremony that produced it has been
        verified, so this is a write of something already proven, not a place where
        a signature gets checked.

        A credential id that is already registered is refused rather than moved:
        silently re-pointing it would hand the new account a credential whose
        public key this server is holding for the old one.
        """

        with self._lock:
            data = self._read()
            record = self._find(data, account_id)
            registered = {
                existing["credential_id"]
                for user in data["users"]
                for existing in user.get("passkeys", [])
            }
            if credential["credential_id"] in registered:
                raise CredentialBusy("That passkey is already registered to an account.")

            record.setdefault("passkeys", []).append(credential)
            self._write(data)

    def remove_passkey(self, account_id: str, credential_id: str) -> None:
        """Drop one credential. Raising when the account does not own it is the
        point: a caller that names a credential it cannot prove it owns must be
        told, not silently left with a credential still registered."""

        with self._lock:
            data = self._read()
            record = self._find(data, account_id)
            kept = [c for c in record.get("passkeys", []) if c["credential_id"] != credential_id]
            if len(kept) == len(record.get("passkeys", [])):
                raise CredentialNotFound("This account has no such passkey.")

            record["passkeys"] = kept
            self._write(data)

    def passkey(self, credential_id: str) -> dict[str, Any] | None:
        """The stored credential a sign-in presented, whatever account holds it.

        The credential id is unique across the store, so a sign-in that arrives
        with one needs exactly this much to find the public key it must be
        verified against — and `None` for an unknown one, which is what tells the
        caller to refuse rather than to look for another credential.
        """

        with self._lock:
            return next(
                (
                    credential
                    for user in self._read()["users"]
                    for credential in user.get("passkeys", [])
                    if credential["credential_id"] == credential_id
                ),
                None,
            )

    def credentials(self, account_id: str) -> list[dict[str, Any]]:
        """Every credential an account has registered, so a browser creating
        another one can be told to exclude them."""

        with self._lock:
            return list(self._find(self._read(), account_id).get("passkeys", []))

    def passkey_sign_in(self, credential_id: str, sign_count: int) -> tuple[Account, str, str]:
        """Mint a session for the account a verified credential belongs to.

        This is the passkey equivalent of `authenticate`, and it lives here for
        the reason that does: a session is a signature made with this store's
        key, so it is issued at the one place that holds the key rather than
        assembled from a token the caller was handed. `authenticate` takes an
        email and a password; this takes a credential the ceremony already
        proved, which is the same job with a different proof.

        The sign count is written in the same critical section as the session
        issue: a copy of an authenticator reports the count it last used, so the
        value this server records must move in the same step as the sign-in it
        authorises, or a replay can fit between them.
        """

        with self._lock:
            data = self._read()
            record = next(
                (
                    user
                    for user in data["users"]
                    for credential in user.get("passkeys", [])
                    if credential["credential_id"] == credential_id
                ),
                None,
            )
            if record is None:
                raise InvalidCredentials("That passkey is not registered to an account.")

            for credential in record["passkeys"]:
                if credential["credential_id"] == credential_id:
                    credential["sign_count"] = sign_count
            account = self._to_account(record)
            self._write(data)

        return (account, *self._issue(account, uuid.uuid4().hex))

    @staticmethod
    def _find(data: dict[str, Any], account_id: str) -> dict[str, Any]:
        record = next((user for user in data["users"] if user["id"] == account_id), None)
        if record is None:
            raise AccountError("That token names an account that no longer exists.")
        return record

    @staticmethod
    def _to_account(record: dict[str, Any]) -> Account:
        return Account(
            id=record["id"], email=record["email"], session_version=record["session_version"]
        )