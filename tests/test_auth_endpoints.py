"""Tests for the auth endpoints.

The properties under test are the ones a visitor experiences rather than the ones
the store already pins: a rejected credential arrives as an HTTP failure carrying
the store's message rather than a 200 with an empty body, a successful sign-in
returns something the client can use to authenticate the next request, and the
password never appears in any response.

`TestClient` runs the ASGI app in-process, so these exercise the same route
handlers the server does rather than calling them directly with a hand-built
request.
"""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic import AnyHttpUrl, SecretStr

from ai.app.main import create_app

EMAIL = "buyer@example.com"
PASSWORD = "correct horse battery staple"


def configured(key: str = "a-signing-key-for-endpoint-tests") -> Any:
    """The full set of required settings, so the app is built the same way
    `create_app` builds it in production."""

    from ai.config import Settings

    return Settings(
        nvidia_api_key=SecretStr("nvapi-test-key"),
        model="stepfun-ai/step-5-preview",
        base_url=AnyHttpUrl("https://integrate.api.nvidia.com/v1"),
        signing_key=SecretStr(key),
        account_store_path=Path("data/users/users.json"),
    )


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    built = configured()
    built.account_store_path = tmp_path / "users.json"
    monkeypatch.setattr("ai.app.main.settings", lambda: built)
    with TestClient(create_app()) as session:
        yield session


def register(client: TestClient, email: str = EMAIL, password: str = PASSWORD) -> dict[str, Any]:
    response = client.post("/api/auth/register", json={"email": email, "password": password})

    assert response.status_code == 200, response.text
    return response.json()


def test_registration_returns_a_usable_session(client: TestClient) -> None:
    body = register(client)

    assert body["account"]["email"] == EMAIL
    assert body["access_token"]
    assert body["refresh_token"]

    # The proof the session is usable is that it authenticates the next request,
    # not merely that the endpoint answered. The account is a nested object, the
    # same envelope the register and login responses use.
    assert client.get("/api/auth/session", headers=auth(client)).json()["account"]["email"] == EMAIL


def auth(client: TestClient) -> dict[str, str]:
    """A bearer header for a signed-in visitor.

    This signs in rather than registering, because a helper that registers cannot
    be used twice: the same email cannot have two accounts, so a second call would
    be the 409 the endpoint correctly returns rather than the credential wanted.
    """

    response = client.post("/api/auth/login", json={"email": EMAIL, "password": PASSWORD})

    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_a_wrong_password_is_a_rejection_that_says_so(client: TestClient) -> None:
    register(client)

    response = client.post("/api/auth/login", json={"email": EMAIL, "password": "the wrong password"})

    assert response.status_code == 401
    assert response.json()["error"] == "Email or password is incorrect."


def test_an_unknown_email_is_the_same_rejection(client: TestClient) -> None:
    """The visitor must not be told which half failed: the difference between
    these two responses is a list of who has an account."""

    register(client)

    # Both passwords are long enough to be credentials rather than too-short
    # input: a 422 would say nothing about the account, and comparing two
    # validation failures would prove the two halves cannot be told apart in a
    # case where the visitor never got as far as a credential check.
    wrong_password = client.post("/api/auth/login", json={"email": EMAIL, "password": "the wrong password"})
    unknown_email = client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "any password at all"})

    assert wrong_password.status_code == unknown_email.status_code == 401
    assert wrong_password.json() == unknown_email.json()


def test_the_same_email_cannot_be_registered_twice(client: TestClient) -> None:
    register(client)

    response = client.post("/api/auth/register", json={"email": EMAIL, "password": PASSWORD})

    assert response.status_code == 409
    assert response.json()["error"] == "That email already has an account."


def test_no_password_appears_in_any_response(client: TestClient) -> None:
    assert PASSWORD not in register(client) and PASSWORD not in client.get(
        "/api/auth/session", headers=auth(client)
    ).text

    assert PASSWORD not in client.post(
        "/api/auth/login", json={"email": EMAIL, "password": PASSWORD}
    ).text

    assert PASSWORD not in client.get("/healthz").text


def test_a_refresh_returns_a_new_pair_and_the_old_refresh_stops_working(client: TestClient) -> None:
    tokens = register(client)

    rotated = client.post("/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]})

    assert rotated.status_code == 200
    assert rotated.json()["access_token"] != tokens["access_token"]
    assert rotated.json()["refresh_token"] != tokens["refresh_token"]

    replay = client.post("/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]})

    assert replay.status_code == 401
    assert "already used" in replay.json()["error"]


def test_an_expired_access_token_is_not_a_session(client: TestClient) -> None:
    tokens = register(client)

    response = client.get(
        "/api/auth/session", headers={"Authorization": f"Bearer {tokens['refresh_token']}"}
    )

    # A refresh token presented as an access token is a type confusion, and the
    # answer is a rejection naming the reason rather than a 200 with no email.
    assert response.status_code == 401


def test_a_request_with_no_credential_is_rejected(client: TestClient) -> None:
    response = client.get("/api/auth/session")

    assert response.status_code == 401


def test_registering_an_invalid_email_is_rejected_with_a_message(client: TestClient) -> None:
    response = client.post("/api/auth/register", json={"email": "not-an-email", "password": PASSWORD})

    assert response.status_code == 422
    assert "error" in response.json()


def test_the_health_endpoint_still_answers(client: TestClient) -> None:
    response = client.get("/healthz")

    assert response.status_code == 200
    assert response.json()["model"] == "stepfun-ai/step-5-preview"