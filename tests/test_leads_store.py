"""The lead store's rules, as behaviour a request can observe."""

from __future__ import annotations

import pytest

from ai.leads.store import LeadStore


@pytest.fixture
def store(tmp_path) -> LeadStore:
    return LeadStore(tmp_path / "leads.json")


def test_a_stage_change_writes_one_entry_with_actor_before_and_after(store):
    lead = store.create(
        name="Sara Nasser",
        reference="TR-1042",
        contact="sara@example.com",
        note="Wants a viewing in Oakwood.",
        actor="operator@example.com",
    )

    store.move(lead.id, "contacted", actor="operator@example.com")

    entries = store.activity(lead.id)
    assert len(entries) == 2
    change = entries[-1]
    assert change.action == "stage"
    assert change.actor == "operator@example.com"
    assert change.before == "new"
    assert change.after == "contacted"
    assert change.at


def test_a_lead_is_captured_at_the_first_stage(store):
    lead = store.create(
        name="Amir Haddad",
        reference="TR-1043",
        contact="amir@example.com",
        note="",
        actor="operator@example.com",
    )

    assert lead.stage == "new"


def test_moving_to_an_unknown_stage_is_refused(store):
    lead = store.create(
        name="Amir Haddad",
        reference="TR-1043",
        contact="amir@example.com",
        note="",
        actor="operator@example.com",
    )

    with pytest.raises(ValueError):
        store.move(lead.id, "archived", actor="operator@example.com")


def test_a_second_run_is_a_new_snapshot_not_an_edited_one(store):
    lead = store.create(
        name="Lina Farouk",
        reference="TR-1050",
        contact="lina@example.com",
        note="",
        actor="operator@example.com",
    )

    first = store.underwrite(lead.id, 300_000, 285_000, 2_400, 900, actor="operator@example.com")
    second = store.underwrite(lead.id, 300_000, 275_000, 2_400, 900, actor="operator@example.com")

    assert first.id != second.id
    snapshots = store.snapshots(lead.id)
    assert [snapshot.id for snapshot in snapshots] == [first.id, second.id]
    assert snapshots[0].cap_rate != snapshots[1].cap_rate
    assert store.latest(lead.id).id == second.id


def test_a_snapshot_records_the_assumptions_it_was_run_from(store):
    lead = store.create(
        name="Lina Farouk",
        reference="TR-1050",
        contact="lina@example.com",
        note="",
        actor="operator@example.com",
    )

    snapshot = store.underwrite(
        lead.id, 300_000, 285_000, 2_400, 900, actor="operator@example.com"
    )

    assert snapshot.assumptions == {
        "asking_price": 300_000,
        "offer_price": 285_000,
        "monthly_rent": 2_400,
        "monthly_expenses": 900,
    }
    assert snapshot.annual_noi == (2_400 - 900) * 12
    assert snapshot.cap_rate == pytest.approx(snapshot.annual_noi / 285_000)
    assert snapshot.approved_by is None


def test_approving_is_refused_for_an_agent_and_allowed_for_a_person(store):
    lead = store.create(
        name="Lina Farouk",
        reference="TR-1050",
        contact="lina@example.com",
        note="",
        actor="operator@example.com",
    )
    snapshot = store.underwrite(
        lead.id, 300_000, 285_000, 2_400, 900, actor="agent:concierge"
    )

    with pytest.raises(PermissionError):
        store.approve(lead.id, snapshot.id, actor="agent:concierge")

    approved = store.approve(lead.id, snapshot.id, actor="operator@example.com")
    assert approved.approved_by == "operator@example.com"
    assert store.latest(lead.id).approved_by == "operator@example.com"


def test_a_snapshot_cannot_be_approved_twice(store):
    lead = store.create(
        name="Lina Farouk",
        reference="TR-1050",
        contact="lina@example.com",
        note="",
        actor="operator@example.com",
    )
    snapshot = store.underwrite(
        lead.id, 300_000, 285_000, 2_400, 900, actor="operator@example.com"
    )
    store.approve(lead.id, snapshot.id, actor="operator@example.com")

    with pytest.raises(PermissionError):
        store.approve(lead.id, snapshot.id, actor="someone-else@example.com")


def test_activity_returns_only_the_lead_that_was_asked_about(store):
    first = store.create(
        name="Sara Nasser",
        reference="TR-1042",
        contact="sara@example.com",
        note="",
        actor="operator@example.com",
    )
    second = store.create(
        name="Amir Haddad",
        reference="TR-1043",
        contact="amir@example.com",
        note="",
        actor="operator@example.com",
    )
    store.move(first.id, "contacted", actor="operator@example.com")
    store.move(second.id, "contacted", actor="operator@example.com")

    assert [entry.lead_id for entry in store.activity(second.id)] == [second.id, second.id]
    assert all(entry.lead_id == first.id for entry in store.activity(first.id))


def test_a_lead_is_refused_with_a_name_not_an_empty_result(store):
    with pytest.raises(KeyError):
        store.lead("does-not-exist")


def test_deleting_a_lead_removes_its_comps_snapshots_and_activity(store):
    lead = store.create(
        name="Sara Nasser",
        reference="TR-1042",
        contact="sara@example.com",
        note="",
        actor="operator@example.com",
    )
    store.move(lead.id, "contacted", actor="operator@example.com")
    store.add_comp(lead.id, "12 Oakwood", 310_000, "2026-09-01")
    store.underwrite(lead.id, 300_000, 285_000, 2_400, 900, actor="operator@example.com")

    store.remove(lead.id)

    assert store.leads() == []
    assert store.snapshots(lead.id) == []
    assert store.activity(lead.id) == []


def test_a_comp_belongs_to_a_lead_that_exists(store):
    lead = store.create(
        name="Sara Nasser",
        reference="TR-1042",
        contact="sara@example.com",
        note="",
        actor="operator@example.com",
    )
    store.add_comp(lead.id, "12 Oakwood", 310_000, "2026-09-01")

    with pytest.raises(KeyError):
        store.add_comp("no-such-lead", "14 Oakwood", 300_000, "2026-09-01")

    with pytest.raises(KeyError):
        store.remove_comp(lead.id, "no-such-comp")


def test_comps_returns_only_the_lead_that_was_asked_about(store):
    first = store.create("A", "TR-1", "a@example.com", "", actor="op@example.com")
    second = store.create("B", "TR-2", "b@example.com", "", actor="op@example.com")
    store.add_comp(first.id, "12 Oakwood", 310_000, "2026-09-01")

    assert [c.address for c in store.comps(first.id)] == ["12 Oakwood"]
    assert store.comps(second.id) == []