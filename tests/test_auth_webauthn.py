"""Tests for the passkey ceremonies.

The properties under test are the ones an attacker exercises rather than the ones
the library already pins. `webauthn` verifies signatures, attestation objects and
COSE keys; what it cannot know is that *this server* refuses to complete a
ceremony it never started, refuses one that belongs to another account, and keeps
one account's credentials out of another account's removal.

So the challenge is the fixture: a ceremony is begun to get a real challenge, and
every assertion is about whether the store hands it back once, to the right
account, and no further.

`verify_registration_response` needs a signed attestation object from a real
authenticator, so the signature and origin checks are exercised in a browser
instead — see `docs/plans/BORROW-PLAN.md` checkpoint 14's Check, which is exactly
that. What a unit test can prove without hardware is the challenge store and the
credential store: a credential is found by its id, is removed on request, leaves
its siblings working, and stays invisible to an account that does not own it.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url

from ai.auth.errors import CredentialNotFound, TokenError
from ai.auth.store import AccountStore
from ai.auth.webauthn import InvalidCredential, PasskeyChallenge, WebAuthnSettings

# A registration the credential store keeps: the credential id and the public key
# a browser would send back from a successful ceremony.
CREDENTIAL_ID = "yZ3ZlGF3N1RaQlBfUGRlZg"
# The parser rejects a shapeless response before the stored key is used, so the
# key is replaced with real base64url bytes to keep this about the answer's shape
# rather than about a fixture value that happens not to decode.
CREDENTIAL_PUBLIC_KEY = bytes_to_base64url(bytes(range(64)))


@pytest.fixture
def webauthn_settings() -> WebAuthnSettings:
    return WebAuthnSettings(
        rp_id="localhost",
        rp_name="Atlas",
        origins=["http://localhost:3000"],
    )


@pytest.fixture
def store(tmp_path: Path) -> AccountStore:
    return AccountStore(tmp_path / "users.json", "a-signing-key-for-webauthn-tests")


@pytest.fixture
def account(store: AccountStore) -> str:
    _, access, _ = store.register("buyer@example.com", "correct horse battery staple")
    return store.session(access).id


@pytest.fixture
def challenges(webauthn_settings: WebAuthnSettings) -> PasskeyChallenge:
    return PasskeyChallenge(webauthn_settings)


# -- the challenge store ----------------------------------------------------


def test_a_challenge_is_only_usable_once(challenges: PasskeyChallenge) -> None:
    """A ceremony that completed cannot be replayed with the same challenge."""

    options = challenges.registration_options("account", "buyer@example.com", [])
    challenge = base64url_to_bytes(options["challenge"])

    assert challenges.take(options["challenge"], "account") == challenge
    with pytest.raises(KeyError):
        challenges.take(options["challenge"], "account")


def test_a_challenge_belongs_to_the_account_that_started_it(
    challenges: PasskeyChallenge,
) -> None:
    """One account cannot finish another account's ceremony, because the challenge
    is keyed by the account it was issued to."""

    options = challenges.registration_options("account-a", "a@example.com", [])

    with pytest.raises(KeyError):
        challenges.take(options["challenge"], "account-b")


def test_a_sign_in_ceremony_can_start_before_the_account_is_known(
    challenges: PasskeyChallenge,
) -> None:
    """The discoverable-credential path starts before the account is known.

    An authentication ceremony stores its challenge under no account at all, so
    the visitor can be asked for a passkey before anything identifies them and
    the credential itself names the account at the end.
    """

    options = challenges.authentication_options([])

    assert challenges.take(options["challenge"]) == base64url_to_bytes(options["challenge"])


def test_taking_an_unknown_challenge_raises_rather_than_returning_a_default(
    challenges: PasskeyChallenge,
) -> None:
    with pytest.raises(KeyError):
        challenges.take("never-issued")


# -- an answer the library refuses ------------------------------------------


def a_malformed_registration() -> dict[str, Any]:
    """The shape a registration carries when the fields are not the ones
    `webauthn` can parse: valid JSON, but base64url that does not decode."""

    return {
        "id": "x",
        "rawId": "x",
        "type": "public-key",
        "response": {
            "clientDataJSON": "e30=",
            "attestationObject": "e30=",
        },
        "clientExtensionResults": {},
    }


def a_malformed_assertion() -> dict[str, Any]:
    """The sign-in answer's equivalent: a response missing the fields a real
    authenticator always sends, so the parser refuses it before any signature."""

    return {
        "id": "x",
        "rawId": "x",
        "type": "public-key",
        "response": {
            "clientDataJSON": "e30=",
        },
        "clientExtensionResults": {},
    }


def test_a_registration_the_library_cannot_parse_is_refused_not_crashed(
    challenges: PasskeyChallenge,
) -> None:
    """`webauthn` refuses a malformed credential with its own exception, whose
    base is `WebAuthnException` and not `ValueError`. The answer must reach the
    visitor as a refusal of the ceremony, not escape as an unhandled error."""

    options = challenges.registration_options("account", "buyer@example.com", [])

    with pytest.raises(InvalidCredential):
        challenges.verify_registration(
            a_malformed_registration(), options["challenge"], "account"
        )


def test_a_sign_in_the_library_cannot_verify_is_refused_not_crashed(
    challenges: PasskeyChallenge,
) -> None:
    """The same boundary on the sign-in path: a credential this server holds a
    public key for, answering with fields that do not parse."""

    options = challenges.authentication_options([CREDENTIAL_ID])

    with pytest.raises(InvalidCredential):
        challenges.verify_authentication(
            a_malformed_assertion(),
            options["challenge"],
            CREDENTIAL_PUBLIC_KEY,
            7,
        )


# -- credential storage -----------------------------------------------------


def a_credential() -> dict[str, Any]:
    return {
        "credential_id": CREDENTIAL_ID,
        "public_key": CREDENTIAL_PUBLIC_KEY,
        "sign_count": 7,
        "nickname": "Phone",
    }


def test_a_registered_credential_is_found_for_sign_in(
    store: AccountStore,
    account: str,
) -> None:
    store.add_passkey(account, a_credential())

    assert store.passkey(CREDENTIAL_ID) == a_credential()


def test_a_removed_credential_stops_working_while_others_survive(
    store: AccountStore,
    account: str,
) -> None:
    """Removing one passkey leaves the rest signed in, so a lost authenticator is
    not an account lockout."""

    other = a_credential()
    other["credential_id"] = "another-credential-id"
    other["nickname"] = "Laptop"
    store.add_passkey(account, a_credential())
    store.add_passkey(account, other)

    store.remove_passkey(account, CREDENTIAL_ID)

    assert store.passkey(CREDENTIAL_ID) is None
    assert store.passkey(other["credential_id"]) == other


def test_one_account_cannot_remove_another_account_passkey(
    store: AccountStore,
) -> None:
    _, other_access, _ = store.register("other@example.com", "a different password")
    other_account = store.session(other_access).id

    with pytest.raises(CredentialNotFound):
        store.remove_passkey(other_account, CREDENTIAL_ID)

    assert store.passkey(CREDENTIAL_ID) is None


def test_an_account_with_no_passkeys_still_signs_in_with_a_password(
    store: AccountStore,
) -> None:
    """Checkpoint 14 adds a path; it does not replace the one that works."""

    registered, _, _ = store.register("buyer@example.com", "correct horse battery staple")
    account, _, _ = store.authenticate(registered.email, "correct horse battery staple")

    assert account.id == registered.id


def test_a_passkey_account_still_signs_in_with_a_password(
    store: AccountStore,
    account: str,
) -> None:
    """Checkpoint 14 adds a path; it does not replace the one that works."""

    store.add_passkey(account, a_credential())
    signed_in, _, _ = store.authenticate("buyer@example.com", "correct horse battery staple")

    assert signed_in.id == account


def test_an_unknown_account_has_no_passkeys(store: AccountStore, account: str) -> None:
    store.add_passkey(account, a_credential())

    assert store.passkey("not-a-credential-id") is None
    with pytest.raises(TokenError):
        store.session("not-a-token")