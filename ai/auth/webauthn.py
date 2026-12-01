"""Passkeys: a second way into an account that already has a password.

Three things live here rather than in the routes, because each is a rule the
routes would otherwise restate and could disagree about:

- **`rp_id` comes from configuration, never from the request.** RP_ID is this
  server's effective domain, and taking it from the request is the most common
  WebAuthn misconfiguration there is: an origin check that trusts its own input
  verifies nothing.
- **A ceremony must be finished by the browser that started it.** The challenge is
  minted by this process and single-use, so a response to a ceremony nobody began
  is refused before any signature is checked.
- **A credential belongs to one account.** Removing it ends only that credential,
  so one lost authenticator is not the whole account.

The signature, attestation and COSE-key checks are `webauthn`'s. That library
parses the CBOR attestation object and the COSE key, which is exactly the wheel
that must not be reinvented; this module decides who is allowed to ask, and the
routes decide what the visitor reads.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any

from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import (
    base64url_to_bytes,
    bytes_to_base64url,
    generate_challenge,
    options_to_json_dict,
)
from webauthn.helpers.exceptions import WebAuthnException
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

# A challenge is worth taking only in the moment it was issued. 120 seconds is the
# window a human has to answer a browser prompt, and the ceremony is refused after
# it rather than trusting a challenge that has been waiting in memory since this
# morning.
CHALLENGE_TTL_SECONDS = 120

__all__ = [
    "CHALLENGE_TTL_SECONDS",
    "InvalidCredential",
    "PasskeyChallenge",
    "WebAuthnSettings",
]


@dataclass(frozen=True)
class WebAuthnSettings:
    """The WebAuthn deployment: which domain this server speaks for, and which
    origins a browser may genuinely be calling from.

    `origins` is a list because one RP ID can be served from more than one origin
    during development (`localhost:3000` for the Next.js server, `localhost:8000`
    for this one). `webauthn` accepts either a single origin or a list, so the
    type is stated here rather than normalised at each call site.
    """

    rp_id: str
    rp_name: str
    origins: list[str]


class InvalidCredential(Exception):
    """A ceremony that did not complete. The message is safe to show the visitor.

    Separate from `AccountError` because the caller is not necessarily signed in:
    a sign-in attempt that never reached an account is a refusal of the ceremony
    rather than of a credential pair.
    """


@dataclass
class _Challenge:
    value: bytes
    account_id: str | None
    expires_at: float


class PasskeyChallenge:
    """The challenge store: which ceremony this process started, and for whom.

    In memory only, and deliberately so. A challenge persisted to disk would
    outlive the process and be replayable by anyone who could read the file, and a
    shared store (Redis) would add a moving part this deployment has not asked
    for. The consequence is declared rather than hidden: this server must run as
    one process, which `AccountStore` already requires for the same reason.
    """

    def __init__(self, settings: WebAuthnSettings) -> None:
        self._settings = settings
        self._challenges: dict[str, _Challenge] = {}

    # -- registration --------------------------------------------------------

    def registration_options(
        self, account_id: str | None, email: str, exclude_ids: list[str]
    ) -> dict[str, Any]:
        """What `navigator.credentials.create()` needs, as a plain object.

        `user_id` is the account id: an opaque handle the browser stores inside the
        credential, so a sign-in names the account without the authenticator ever
        seeing the email address.

        `exclude_credentials` is how an authenticator is told about a credential
        that already exists, so a browser refuses to register the same passkey
        twice rather than producing a duplicate this server would have to
        reconcile.
        """

        options = generate_registration_options(
            rp_id=self._settings.rp_id,
            rp_name=self._settings.rp_name,
            user_id=_user_handle(account_id),
            user_name=email,
            challenge=_new_challenge(),
            # Resident credentials are what makes an email-first sign-in work: the
            # authenticator can name the account itself, so the visitor need not
            # type the address before the passkey can answer.
            authenticator_selection=AuthenticatorSelectionCriteria(
                resident_key=ResidentKeyRequirement.REQUIRED,
                user_verification=UserVerificationRequirement.REQUIRED,
            ),
            exclude_credentials=[_descriptor(i) for i in exclude_ids],
        )

        self._remember(options.challenge, account_id)
        return options_to_json_dict(options)

    # -- authentication ------------------------------------------------------

    def authentication_options(self, allow_ids: list[str]) -> dict[str, Any]:
        """What `navigator.credentials.get()` needs, as a plain object.

        An empty `allow_credentials` is the discoverable-credential sign-in: the
        authenticator picks the account itself, which is what lets a visitor sign
        in by passkey alone. Naming credential ids narrows it to the ones this
        account already registered. The library turns a falsy list into `[]`, so
        the empty list is passed through rather than normalised to `None`, which
        the library would turn straight back into `[]`.
        """

        options = generate_authentication_options(
            rp_id=self._settings.rp_id,
            challenge=_new_challenge(),
            allow_credentials=[_descriptor(i) for i in allow_ids],
            user_verification=UserVerificationRequirement.REQUIRED,
        )

        self._remember(options.challenge, None)
        return options_to_json_dict(options)

    # -- verification --------------------------------------------------------

    def verify_registration(
        self,
        credential: dict[str, Any],
        challenge: str,
        account_id: str | None = None,
    ) -> tuple[str, str, int]:
        """Check a completed registration, returning the credential id, its public
        key and the sign count to store.

        The challenge is the opaque id the browser echoed back, matched here against
        the ceremony this process minted rather than decoded by the caller. The
        bytes the library compares against are the ones that ceremony was issued
        with, so a string this process never started — including one that is not
        valid base64url at all — is a refusal rather than a crash.
        """

        challenge_bytes = self._take(challenge, account_id)

        try:
            verified = verify_registration_response(
                credential=credential,
                expected_challenge=challenge_bytes,
                expected_origin=self._settings.origins,
                expected_rp_id=self._settings.rp_id,
                # A passkey is a possession factor, so a registration that was not
                # verified by a PIN, a fingerprint or a hardware key is refused
                # rather than accepted as the weaker and more forgeable kind.
                require_user_verification=True,
            )
        except WebAuthnException as exc:
            raise InvalidCredential(f"That passkey could not be registered: {exc}") from exc

        return (
            bytes_to_base64url(verified.credential_id),
            bytes_to_base64url(verified.credential_public_key),
            verified.sign_count,
        )

    def verify_authentication(
        self,
        credential: dict[str, Any],
        challenge: str,
        public_key: str,
        sign_count: int,
        account_id: str | None = None,
    ) -> int:
        """Check a completed sign-in against the credential the account stored,
        returning the sign count to record.

        `public_key` and `sign_count` come from the registration record rather than
        from the request, because a response is only verified against a key this
        server holds: accepting a key the browser chose would let anyone sign as
        anyone.

        The challenge is taken and decoded here for the reason `verify_registration`
        does: a malformed one names no ceremony, so it is a refusal.

        The sign count is the cloned-authenticator check. An authenticator that
        reports a count not above the one this server last saw has been copied,
        because the counter lives inside the authenticator's hardware and a copy of
        it produces the same value.
        """

        challenge_bytes = self._take(challenge, account_id)

        try:
            verified = verify_authentication_response(
                credential=credential,
                expected_challenge=challenge_bytes,
                expected_origin=self._settings.origins,
                expected_rp_id=self._settings.rp_id,
                credential_public_key=base64url_to_bytes(public_key),
                credential_current_sign_count=sign_count,
                require_user_verification=True,
            )
        except WebAuthnException as exc:
            raise InvalidCredential(f"That passkey sign-in was rejected: {exc}") from exc

        # A zero count is not a replay: some authenticators never increment, so the
        # check applies to the ones that do.
        if verified.new_sign_count != 0 and verified.new_sign_count <= sign_count:
            raise InvalidCredential(
                "This passkey reported a sign count it already used, so it may have been copied."
            )

        return verified.new_sign_count

    # -- the store itself ----------------------------------------------------

    def _remember(self, challenge: bytes, account_id: str | None) -> None:
        self._expire()
        self._challenges[bytes_to_base64url(challenge)] = _Challenge(
            value=challenge,
            account_id=account_id,
            expires_at=time.monotonic() + CHALLENGE_TTL_SECONDS,
        )

    def take(self, opaque_id: str, account_id: str | None = None) -> bytes:
        """The challenge a ceremony was started with, removed from the store.

        A `KeyError` names the refusal: there is no ceremony with that id, for that
        account, or still inside its window. Returning `None` would let the caller
        continue with an empty challenge and verify a response against it.
        """

        self._expire()
        stored = self._challenges.get(opaque_id)
        if stored is None or stored.account_id != account_id:
            raise KeyError("no such challenge for this account")
        self._challenges.pop(opaque_id)
        return stored.value

    def _take(self, challenge: str, account_id: str | None) -> bytes:
        """The bytes of a ceremony this process started, named by its opaque id.

        The browser echoes the challenge back as the base64url string it was
        given, which is the id the ceremony was filed under, so the bytes come
        from the store rather than from re-decoding the request: a string this
        process never issued cannot be decoded into the challenge it claims.

        A challenge is only usable by the account the ceremony was started for. A
        registration for a signed-in account is matched against that account; a
        sign-in has no account when it begins, so it matches `None`. Every other
        combination is a ceremony this process did not start for that caller, and
        refuses the ceremony before a signature is looked at.
        """

        try:
            return self.take(challenge, account_id)
        except KeyError as exc:
            raise InvalidCredential("That passkey ceremony was not started here.") from exc

    def _expire(self) -> None:
        deadline = time.monotonic()
        self._challenges = {
            key: stored for key, stored in self._challenges.items() if stored.expires_at > deadline
        }


def _new_challenge() -> bytes:
    """32 random bytes: above the 16-byte minimum the W3C spec requires, at no
    meaningful cost, so there is nothing to gain by paring it back."""

    return generate_challenge()


def _descriptor(credential_id: str) -> PublicKeyCredentialDescriptor:
    """A credential reference for the browser, which works in base64url while the
    library's descriptor works in bytes."""

    return PublicKeyCredentialDescriptor(id=base64url_to_bytes(credential_id))


def _user_handle(account_id: str | None) -> bytes | None:
    """The opaque handle a browser stores in a credential.

    An account id is already opaque — a hex UUID that is not the email address — so
    it is used directly rather than replaced with a second random value this server
    would then have to keep in sync. The spec wants bytes, so the id is encoded as
    UTF-8: it is not a credential id and has no base64url form to decode.

    `None` is the conditional-UI case: the account is not known yet, so the
    authenticator discovers it from the credential itself. The registration is
    bound to that credential on its first successful sign-in instead.
    """

    return None if account_id is None else account_id.encode()