"""The lead endpoints: a session is required, and a missing lead says so.

`TestClient` runs the ASGI app in-process, so these exercise the same routes the
browser calls. The store is pointed at a temporary file, because a lead is a
person's contact details and a test that wrote to the configured store would
register strangers in the developer's own data directory.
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


def configured(tmp_path: Path) -> Any:
    from ai.config import Settings

    return Settings(
        nvidia_api_key="nvapi-test-key",
        model="stepfun-ai/step-5-preview",
        base_url="https://integrate.api.nvidia.com/v1",
        signing_key="a-signing-key-for-endpoint-tests",
        account_store_path=tmp_path / "users.json",
        leads_store_path=tmp_path / "leads.json",
    )


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setattr("ai.app.main.settings", lambda: configured(tmp_path))
    with TestClient(create_app()) as session:
        yield session


def signed_in(client: TestClient, email: str = EMAIL) -> dict[str, str]:
    response = client.post(
        "/api/auth/register", json={"email": email, "password": PASSWORD}
    )
    assert response.status_code == 200, response.text
    token = response.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def capture(store_path: Path) -> str:
    """A lead created directly in the store, so the endpoint test starts from
    known data rather than depending on another endpoint to produce it."""

    from ai.leads.store import LeadStore

    lead = LeadStore(store_path).create(
        name="Sara Nasser",
        reference="TR-1042",
        contact="sara@example.com",
        note="Wants a viewing in Oakwood.",
        actor="operator@example.com",
    )
    return lead.id


def test_the_pipeline_needs_a_session(client: TestClient) -> None:
    response = client.get("/api/leads/pipeline")

    assert response.status_code == 401
    assert "Sign in" in response.json()["error"]


def test_an_empty_board_has_every_stage(client: TestClient) -> None:
    headers = signed_in(client)

    response = client.get("/api/leads/pipeline", headers=headers)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["stages"] == ["new", "contacted", "qualified", "offer", "closed"]
    assert body["columns"]["new"] == []


def test_a_captured_lead_appears_in_the_first_stage(client: TestClient, tmp_path: Path) -> None:
    headers = signed_in(client)
    capture(tmp_path / "leads.json")

    response = client.get("/api/leads/pipeline", headers=headers)

    assert response.status_code == 200
    cards = response.json()["columns"]["new"]
    assert [card["name"] for card in cards] == ["Sara Nasser"]


def test_an_unknown_lead_is_a_404_rather_than_an_empty_answer(client: TestClient) -> None:
    headers = signed_in(client)

    response = client.get("/api/leads/no-such-lead", headers=headers)

    assert response.status_code == 404
    assert "no lead" in response.json()["error"]


def test_activity_returns_only_the_lead_that_was_asked_about(client: TestClient, tmp_path: Path) -> None:
    headers = signed_in(client)
    lead_id = capture(tmp_path / "leads.json")

    response = client.get(f"/api/leads/{lead_id}/activity", headers=headers)

    assert response.status_code == 200, response.text
    entries = response.json()["activity"]
    assert [entry["lead_id"] for entry in entries] == [lead_id]
    assert entries[0]["before"] is None
    assert entries[0]["after"] == "new"


def test_a_missing_leads_activity_is_a_404_not_an_empty_list(client: TestClient) -> None:
    headers = signed_in(client)

    response = client.get("/api/leads/no-such-lead/activity", headers=headers)

    assert response.status_code == 404