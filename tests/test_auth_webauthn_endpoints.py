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

from ai.app.main import create_app

EMAIL = "buyer@example.com"
PASSWORD = "correct horse battery staple"
RP_ID = "localhost"


def configured() -> Any:
    """The full set of required settings, so the app is built the same way
    `create_app` builds it in production."""

    from ai.config import Settings

    return Settings(
        nvidia_api_key="nvapi-test-key",
        model="stepfun-ai/step-5-preview",
        base_url="https://integrate.api.nvidia.com/v1",
        signing_key="a-signing-key-for-endpoint-tests",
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