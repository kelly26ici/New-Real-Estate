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
from pydantic import AnyHttpUrl, SecretStr

from ai.app.main import create_app

EMAIL = "buyer@example.com"
PASSWORD = "correct horse battery staple"


def configured(tmp_path: Path) -> Any:
    from ai.config import Settings

    return Settings(
        nvidia_api_key=SecretStr("nvapi-test-key"),
        model="stepfun-ai/step-5-preview",
        base_url=AnyHttpUrl("https://integrate.api.nvidia.com/v1"),
        signing_key=SecretStr("a-signing-key-for-endpoint-tests"),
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


# -- writing the pipeline -----------------------------------------------------


def test_capturing_a_lead_records_who_captured_it(client: TestClient) -> None:
    headers = signed_in(client)

    response = client.post(
        "/api/leads",
        json={
            "name": "Omar Farid",
            "reference": "TR-2001",
            "contact": "omar@example.com",
            "note": "Prefers a morning viewing.",
        },
        headers=headers,
    )

    assert response.status_code == 200, response.text
    lead = response.json()["lead"]
    assert lead["stage"] == "new"
    entries = client.get(f"/api/leads/{lead['id']}/activity", headers=headers).json()["activity"]
    assert entries[0]["actor"] == EMAIL
    assert entries[0]["action"] == "captured"


def test_capturing_a_lead_needs_a_session(client: TestClient) -> None:
    response = client.post("/api/leads", json={"name": "X", "reference": "Y", "contact": "z@example.com"})

    assert response.status_code == 401


def test_an_agent_name_is_the_actor_it_names_not_the_signed_in_user(
    client: TestClient,
) -> None:
    headers = signed_in(client)

    response = client.post(
        "/api/leads",
        json={"name": "Rae Lin", "reference": "TR-2002", "contact": "rae@example.com"},
        headers={**headers, "X-Agent-Name": "acquire-bot"},
    )

    assert response.status_code == 200, response.text
    lead_id = response.json()["lead"]["id"]
    entries = client.get(f"/api/leads/{lead_id}/activity", headers=headers).json()["activity"]
    assert entries[0]["actor"] == "agent:acquire-bot"


def test_an_agent_name_without_a_session_is_refused(client: TestClient) -> None:
    response = client.post(
        "/api/leads",
        json={"name": "Rae Lin", "reference": "TR-2003", "contact": "rae@example.com"},
        headers={"X-Agent-Name": "acquire-bot"},
    )

    assert response.status_code == 401
    assert "Sign in" in response.json()["error"]


def test_a_stage_change_writes_one_entry_with_before_and_after(client: TestClient, tmp_path: Path) -> None:
    headers = signed_in(client)
    lead_id = capture(tmp_path / "leads.json")

    response = client.post(
        f"/api/leads/{lead_id}/stage", json={"stage": "contacted"}, headers=headers
    )

    assert response.status_code == 200, response.text
    assert response.json()["lead"]["stage"] == "contacted"
    stage_entries = [
        entry
        for entry in client.get(f"/api/leads/{lead_id}/activity", headers=headers).json()["activity"]
        if entry["action"] == "stage"
    ]
    assert len(stage_entries) == 1
    assert stage_entries[0]["before"] == "new"
    assert stage_entries[0]["after"] == "contacted"
    assert stage_entries[0]["at"]


def test_an_unknown_stage_is_refused_not_stored(client: TestClient, tmp_path: Path) -> None:
    headers = signed_in(client)
    lead_id = capture(tmp_path / "leads.json")

    response = client.post(
        f"/api/leads/{lead_id}/stage", json={"stage": "negotiating"}, headers=headers
    )

    assert response.status_code == 422
    assert response.json()["error"]
    board = client.get("/api/leads/pipeline", headers=headers).json()
    assert len(board["columns"]["new"]) == 1


def test_a_second_underwriting_run_is_a_new_snapshot_not_an_edited_one(
    client: TestClient, tmp_path: Path
) -> None:
    headers = signed_in(client)
    lead_id = capture(tmp_path / "leads.json")
    first = {
        "asking_price": 285000,
        "offer_price": 265000,
        "monthly_rent": 2400,
        "monthly_expenses": 900,
    }

    posted = client.post(f"/api/leads/{lead_id}/underwrite", json=first, headers=headers)
    assert posted.status_code == 200, posted.text
    again = client.post(
        f"/api/leads/{lead_id}/underwrite", json={**first, "offer_price": 250000}, headers=headers
    )

    assert again.status_code == 200, again.text
    latest = client.get(f"/api/leads/{lead_id}/underwriting/latest", headers=headers).json()
    assert latest["snapshot"]["assumptions"]["offer_price"] == 250000
    assert latest["snapshot"]["cap_rate"] != posted.json()["snapshot"]["cap_rate"]


def test_a_snapshot_is_refused_when_an_assumption_cannot_be_run(
    client: TestClient, tmp_path: Path
) -> None:
    headers = signed_in(client)
    lead_id = capture(tmp_path / "leads.json")

    response = client.post(
        f"/api/leads/{lead_id}/underwrite",
        json={
            "asking_price": 285000,
            "offer_price": 0,
            "monthly_rent": 2400,
            "monthly_expenses": 900,
        },
        headers=headers,
    )

    assert response.status_code == 422
    assert "offer_price" in response.json()["error"]
    latest = client.get(f"/api/leads/{lead_id}/underwriting/latest", headers=headers).json()
    assert latest["snapshot"] is None


def test_a_lead_with_no_snapshots_has_a_null_latest(client: TestClient, tmp_path: Path) -> None:
    headers = signed_in(client)
    lead_id = capture(tmp_path / "leads.json")

    response = client.get(f"/api/leads/{lead_id}/underwriting/latest", headers=headers)

    assert response.status_code == 200
    assert response.json()["snapshot"] is None


def test_an_agent_cannot_approve_a_snapshot(client: TestClient, tmp_path: Path) -> None:
    headers = signed_in(client)
    lead_id = capture(tmp_path / "leads.json")
    client.post(
        f"/api/leads/{lead_id}/underwrite",
        json={
            "asking_price": 285000,
            "offer_price": 265000,
            "monthly_rent": 2400,
            "monthly_expenses": 900,
        },
        headers=headers,
    )
    snapshot = client.get(f"/api/leads/{lead_id}/underwriting/latest", headers=headers).json()

    response = client.post(
        f"/api/leads/{lead_id}/underwriting/{snapshot['snapshot']['id']}/approve",
        headers={**headers, "X-Agent-Name": "approval-bot"},
    )

    assert response.status_code == 403
    assert "human-only" in response.json()["error"]


def test_a_human_with_a_session_can_approve_a_snapshot(client: TestClient, tmp_path: Path) -> None:
    headers = signed_in(client)
    lead_id = capture(tmp_path / "leads.json")
    client.post(
        f"/api/leads/{lead_id}/underwrite",
        json={
            "asking_price": 285000,
            "offer_price": 265000,
            "monthly_rent": 2400,
            "monthly_expenses": 900,
        },
        headers=headers,
    )
    snapshot_id = client.get(
        f"/api/leads/{lead_id}/underwriting/latest", headers=headers
    ).json()["snapshot"]["id"]

    response = client.post(
        f"/api/leads/{lead_id}/underwriting/{snapshot_id}/approve", headers=headers
    )

    assert response.status_code == 200, response.text
    approved = response.json()["snapshot"]
    assert approved["approved_by"] == EMAIL
    assert approved["id"] == snapshot_id


def test_a_snapshot_cannot_be_approved_twice(client: TestClient, tmp_path: Path) -> None:
    headers = signed_in(client)
    lead_id = capture(tmp_path / "leads.json")
    client.post(
        f"/api/leads/{lead_id}/underwrite",
        json={
            "asking_price": 285000,
            "offer_price": 265000,
            "monthly_rent": 2400,
            "monthly_expenses": 900,
        },
        headers=headers,
    )
    snapshot_id = client.get(
        f"/api/leads/{lead_id}/underwriting/latest", headers=headers
    ).json()["snapshot"]["id"]
    client.post(f"/api/leads/{lead_id}/underwriting/{snapshot_id}/approve", headers=headers)

    response = client.post(
        f"/api/leads/{lead_id}/underwriting/{snapshot_id}/approve", headers=headers
    )

    assert response.status_code == 403
    assert "already been approved" in response.json()["error"]


def test_deleting_a_lead_removes_it_from_the_board(client: TestClient, tmp_path: Path) -> None:
    headers = signed_in(client)
    lead_id = capture(tmp_path / "leads.json")

    response = client.delete(f"/api/leads/{lead_id}", headers=headers)

    assert response.status_code == 200, response.text
    board = client.get("/api/leads/pipeline", headers=headers).json()
    assert board["columns"]["new"] == []
    assert client.get(f"/api/leads/{lead_id}", headers=headers).status_code == 404


def test_deleting_an_unknown_lead_is_a_404(client: TestClient) -> None:
    headers = signed_in(client)

    response = client.delete("/api/leads/no-such-lead", headers=headers)

    assert response.status_code == 404


def test_a_comp_belongs_to_a_lead_that_exists(client: TestClient, tmp_path: Path) -> None:
    headers = signed_in(client)
    lead_id = capture(tmp_path / "leads.json")

    response = client.post(
        f"/api/leads/{lead_id}/comps",
        json={"address": "18 Oakwood Rise", "sold_price": 272000, "sold_at": "2026-09-14"},
        headers=headers,
    )

    assert response.status_code == 200, response.text
    comp = response.json()["comp"]
    assert comp["lead_id"] == lead_id
    assert comp["sold_price"] == 272000


def test_a_comp_for_an_unknown_lead_is_a_404(client: TestClient) -> None:
    headers = signed_in(client)

    response = client.post(
        "/api/leads/no-such-lead/comps",
        json={"address": "18 Oakwood Rise", "sold_price": 272000, "sold_at": "2026-09-14"},
        headers=headers,
    )

    assert response.status_code == 404