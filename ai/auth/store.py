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
from pathlib import Path
from typing import Any

from .passwords import hash_password, verify_password
from .tokens import issue_access_token, issue_refresh_token, verify_access_token, verify_refresh_token


class AccountError(Exception):
    """A sign-in attempt that did not succeed. The message is safe to show the
    visitor; it never says which of the two reasons it was."""


class InvalidCredentials(AccountError):
    """The email is unknown or the password is wrong. Both are the same error."""


class EmailInUse(AccountError):
    """The email already has an account."""


class SessionRevoked(AccountError):
    """The token family was revoked, so nothing issued under it is still valid."""


class Account:
    """One person, without the secret fields."""

    __slots__ = ("id", "email", "session_version")

    def __init__(self, id: str, email: str, session_version: int) -> None:  # noqa: A002
        self.id = id
        self.email = email
        self.session_version = session_version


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

            account = Account(uuid.uuid4().hex, normalised, 0)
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

    @staticmethod
    def _to_account(record: dict[str, Any]) -> Account:
        return Account(record["id"], record["email"], record["session_version"])