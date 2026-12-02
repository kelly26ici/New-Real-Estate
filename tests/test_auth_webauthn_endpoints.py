"""Tests for the passkey endpoints.

The properties under test are the ones a visitor experiences rather than the ones
the ceremony layer already pins: a registration ceremony must belong to a session,
a response to a ceremony this server never started is refused rather than verified,
and a credential the store has never seen is refused before any signature is
looked at.

The signature, attestation and COSE-key checks are `webauthn`'s and need a real
authenticator, so they are exercised in a browser instead — see
`docs/plans/BORROW-PLAN.md` checkpoint 14's Check, which is exactly that. What a
test can prove without hardware is the route's own rules: who may ask, and what is
refused.

`TestClient` runs the ASGI app in-process, so these exercise the same route
handlers the server does.
"""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic import AnyHttpUrl, SecretStr

from ai.app.main import create_app
from ai.auth.store import AccountStore

EMAIL = "buyer@example.com"
PASSWORD = "correct horse battery staple"
RP_ID = "localhost"
SIGNING_KEY = "a-signing-key-for-endpoint-tests"


def configured() -> Any:
    """The full set of required settings, so the app is built the same way
    `create_app` builds it in production."""

    from ai.config import Settings

    return Settings(
        nvidia_api_key=SecretStr("nvapi-test-key"),
        model="stepfun-ai/step-5-preview",
        base_url=AnyHttpUrl("https://integrate.api.nvidia.com/v1"),
        signing_key=SecretStr(SIGNING_KEY),
        account_store_path=Path("data/users/users.json"),
    )


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    built = configured()
    built.account_store_path = tmp_path / "users.json"
    monkeypatch.setattr("ai.app.main.settings", lambda: built)
    with TestClient(create_app()) as session:
        yield session


def a_credential() -> dict[str, Any]:
    """The shape `navigator.credentials.create()` and `.get()` return, as far as
    the route's own checks look.

    The signature inside it is never checked here, because every request that
    uses it is refused before the library is reached — either the challenge was
    never issued, or the credential is not in the store.
    """

    return {
        "id": "yZ3ZlGF3N1RaQlBfUGRlZg",
        "rawId": "yZ3ZlGF3N1RaQlBfUGRlZg",
        "type": "public-key",
        "response": {"clientDataJSON": "e30", "attestationObject": "e30"},
    }


def a_session(client: TestClient, email: str = EMAIL) -> dict[str, str]:
    response = client.post("/api/auth/register", json={"email": email, "password": PASSWORD})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


# -- registration ------------------------------------------------------------


def test_registering_a_passkey_needs_a_session(client: TestClient) -> None:
    """The options name the account the credential will be attached to, so a
    ceremony nobody is signed in for would bind a credential to nobody."""

    response = client.post("/api/auth/webauthn/register/options")

    assert response.status_code == 401


def test_the_registration_options_carry_the_configured_rp_id(client: TestClient) -> None:
    """RP ID is this server's effective domain and is read from configuration, so
    the browser creates the credential against the domain that will verify it."""

    response = client.post("/api/auth/webauthn/register/options", headers=a_session(client))

    assert response.status_code == 200, response.text
    assert response.json()["options"]["rp"]["id"] == RP_ID


def test_the_registration_options_ask_for_a_resident_key(client: TestClient) -> None:
    """A resident credential is what lets the visitor sign in by passkey alone,
    without typing the email address first."""

    response = client.post("/api/auth/webauthn/register/options", headers=a_session(client))

    criteria = response.json()["options"]["authenticatorSelection"]
    assert criteria["residentKey"] == "required"
    assert criteria["requireResidentKey"] is True
    assert criteria["userVerification"] == "required"


def test_a_registration_for_a_challenge_that_was_never_started_is_refused(
    client: TestClient,
) -> None:
    """The challenge is what makes a ceremony ours. One this process never issued
    is refused before any signature is looked at, whatever the credential says."""

    response = client.post(
        "/api/auth/webauthn/register",
        headers=a_session(client),
        json={"credential": a_credential(), "challenge": "a-challenge-nobody-issued"},
    )

    assert response.status_code == 400
    assert "not started here" in response.json()["error"]


def test_a_registration_must_carry_a_credential_the_browser_recognises(
    client: TestClient,
) -> None:
    """A request missing the credential shape is a request that cannot be a
    ceremony, and it is rejected at the door rather than raising inside the
    library with an error naming a dict key."""

    response = client.post(
        "/api/auth/webauthn/register",
        headers=a_session(client),
        json={"challenge": "a-challenge-nobody-issued"},
    )

    assert response.status_code == 422
    assert "error" in response.json()


# -- authentication ----------------------------------------------------------


def test_a_sign_in_ceremony_needs_no_session(client: TestClient) -> None:
    """A passkey sign-in begins before anything identifies the visitor, which is
    the point: the authenticator names the account, so nothing is typed first."""

    response = client.post("/api/auth/webauthn/authenticate/options")

    assert response.status_code == 200, response.text
    assert response.json()["options"]["rpId"] == RP_ID


def test_a_sign_in_ceremony_offers_no_credential_ids(client: TestClient) -> None:
    """An empty `allowCredentials` is the discoverable-credential path: the browser
    asks the authenticator, rather than being narrowed to ids this account may or
    may not have."""

    response = client.post("/api/auth/webauthn/authenticate/options")

    assert response.json()["options"]["allowCredentials"] == []


def test_a_sign_in_with_a_credential_the_store_has_never_seen_is_refused(
    client: TestClient,
) -> None:
    """An unregistered credential id names no public key to verify against, so it
    is refused as an unknown one rather than looked up further."""

    response = client.post(
        "/api/auth/webauthn/authenticate",
        json={"credential": a_credential(), "challenge": "a-challenge-nobody-issued"},
    )

    assert response.status_code == 401
    assert "not registered" in response.json()["error"]


def test_a_sign_in_response_for_a_challenge_that_was_never_started_is_refused(
    client: TestClient,
) -> None:
    response = client.post(
        "/api/auth/webauthn/authenticate",
        json={"credential": a_credential(), "challenge": "a-challenge-nobody-issued"},
    )

    assert response.status_code == 401


# -- credentials -------------------------------------------------------------


def test_listing_credentials_needs_a_session(client: TestClient) -> None:
    """The list is the visitor's own, and an anonymous request is refused rather
    than answered with an empty one that reads as "you have none"."""

    response = client.get("/api/auth/webauthn/credentials")

    assert response.status_code == 401


def test_removing_a_credential_needs_a_session(client: TestClient) -> None:
    response = client.delete("/api/auth/webauthn/credentials/an-id-nobody-registered")

    assert response.status_code == 401


def test_removing_a_credential_this_account_does_not_own_is_refused(
    client: TestClient,
) -> None:
    """A credential id naming another account's passkey must be refused, not
    removed: the caller proved it holds a session, and that session says nothing
    about a credential it never registered."""

    response = client.delete(
        "/api/auth/webauthn/credentials/an-id-nobody-registered",
        headers=a_session(client),
    )

    assert response.status_code == 404
    assert response.json()["error"] == "This account has no such passkey."


def test_removing_a_credential_the_account_actually_has_removes_it(
    client: TestClient, tmp_path: Path
) -> None:
    """The happy path, proven without an authenticator: the credential is seeded
    into the store the app was built against, so what is under test is that the
    route hands the store the id from the URL and reports success — not that a
    signature verifies, which needs hardware."""

    headers = a_session(client)
    # The same file and key `create_app` used, so this writes to the store the
    # running app reads rather than to a second one standing beside it.
    store = AccountStore(tmp_path / "users.json", SIGNING_KEY)
    account = store.session(headers["Authorization"].removeprefix("Bearer "))
    store.add_passkey(
        account.id,
        {
            "credential_id": "a-real-credential-id",
            "public_key": "not-checked-here",
            "sign_count": 0,
            "nickname": "This device",
        },
    )

    response = client.delete(
        "/api/auth/webauthn/credentials/a-real-credential-id",
        headers=headers,
    )

    assert response.status_code == 200, response.text
    assert store.credentials(account.id) == []


class AFinishedCeremony:
    """A ceremony layer that has already verified, standing in for the one that
    needs hardware.

    The signature, attestation and origin checks are verified against a real
    server with a real credential rather than here, because nothing less than an
    authenticator exercises them. What that leaves this class free to decide is
    the route's own rule: what it does with the credential the ceremony handed
    back. Substituting the boundary entry, not the behaviour under test.
    """

    def __init__(self, *args: object, **kwargs: object) -> None:
        pass

    def registration_options(self, *args: object, **kwargs: object) -> dict[str, Any]:
        return {}

    def verify_registration(self, *args: object, **kwargs: object) -> tuple[str, str, int]:
        return "a-real-credential-id", "not-checked-here", 0

    def authentication_options(self, *args: object, **kwargs: object) -> dict[str, Any]:
        return {}


def test_registering_a_passkey_that_is_already_registered_is_refused(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A credential id an account already registered must be refused with the
    store's own sentence, not left as a 500 the proxy can only report as
    "unknown" — which reads as a refusal to whoever was told it.

    The store refuses rather than moving the credential, because re-pointing it
    would hand the new account a credential whose public key this server is
    holding for the old one."""

    import ai.app.main as the_api

    monkeypatch.setattr(the_api, "PasskeyChallenge", AFinishedCeremony)
    built = configured()
    built.account_store_path = tmp_path / "users.json"
    monkeypatch.setattr(the_api, "settings", lambda: built)

    with TestClient(the_api.create_app()) as client:
        headers = a_session(client)
        store = AccountStore(tmp_path / "users.json", SIGNING_KEY)
        account = store.session(headers["Authorization"].removeprefix("Bearer "))
        store.add_passkey(
            account.id,
            {
                "credential_id": "a-real-credential-id",
                "public_key": "not-checked-here",
                "sign_count": 0,
                "nickname": "This device",
            },
        )

        response = client.post(
            "/api/auth/webauthn/register",
            json={"credential": a_credential(), "challenge": "e30"},
            headers=headers,
        )

    assert response.status_code == 409, response.text
    assert response.json()["error"] == "That passkey is already registered to an account."