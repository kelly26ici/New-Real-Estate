"""The lead pipeline store: one append-only JSON file, one lock.

Two rules the store exists to enforce, both of them the same rule the account
store in `ai/auth/store.py` encodes:

- **The file is replaced, never edited in place.** A process killed mid-write
  leaves the previous complete file, so a failed write cannot leave half a
  pipeline behind.
- **The store is single-process.** One uvicorn worker with an in-process lock;
  two processes appending to the same file would each read the other's committed
  state and overwrite it.

And two rules that are this pipeline's own:

- **Approve is human-only.** A snapshot is a calculation; approving it is a
  decision. The endpoint refuses an actor that names a program, and the refusal
  is the store's to make, so a second entry point cannot disagree about it.
- **Deleting a lead does not orphan its comps.** A comp belongs to the lead's
  context, so it is removed with the lead rather than left behind pointing at
  nothing.
"""

from __future__ import annotations

import json
import os
import threading
import uuid
from dataclasses import asdict
from pathlib import Path
from typing import Any

from .models import STAGES, ActivityEntry, Comp, Lead, UnderwritingSnapshot, is_agent, now_iso
from .underwriting import Assumptions, underwrite

__all__ = ["LeadStore"]


class LeadStore:
    """Every lead pipeline operation, behind one lock."""

    def __init__(self, path: Path) -> None:
        self._path = path
        self._lock = threading.Lock()

    # -- reading and writing the file -------------------------------------

    def _read(self) -> dict[str, Any]:
        """Where the file has no content yet, the empty pipeline.

        Built here rather than copied from a shared template: `dict(TEMPLATE)`
        is a shallow copy, so the lists inside would be the template's lists,
        and one store appending a lead would append it to every store's file.
        """

        empty = {"leads": [], "comps": [], "underwriting": [], "activity": []}
        try:
            raw = self._path.read_text(encoding="utf-8")
        except FileNotFoundError:
            return empty
        return json.loads(raw) if raw.strip() else empty

    def _write(self, data: dict[str, Any]) -> None:
        """Replace the file atomically, so an interrupted write leaves the last
        complete state rather than a truncated one."""

        self._path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self._path.with_name(f".{self._path.name}.{os.getpid()}.tmp")
        temporary.write_text(json.dumps(data, indent=2), encoding="utf-8")
        os.replace(temporary, self._path)

    # -- leads -------------------------------------------------------------

    def create(self, name: str, reference: str, contact: str, note: str, actor: str) -> Lead:
        """Capture one lead at the start of the pipeline."""

        with self._lock:
            data = self._read()
            lead = Lead(
                id=uuid.uuid4().hex,
                name=name,
                reference=reference,
                stage=STAGES[0],
                contact=contact,
                note=note,
                created_at=now_iso(),
            )
            data["leads"].append(asdict(lead))
            data["activity"].append(
                asdict(
                    ActivityEntry(
                        id=uuid.uuid4().hex,
                        lead_id=lead.id,
                        at=lead.created_at,
                        actor=actor,
                        action="captured",
                        after=lead.stage,
                    )
                )
            )
            self._write(data)
        return lead

    def lead(self, lead_id: str) -> Lead:
        """One lead, or a refusal naming that it is not there.

        A missing lead is a 404 the endpoint can return, not an empty result the
        caller has to interpret: "no such lead" is not "no leads".
        """

        with self._lock:
            record = next((l for l in self._read()["leads"] if l["id"] == lead_id), None)
        if record is None:
            raise KeyError(f"no lead {lead_id}")
        return Lead(**record)

    def leads(self) -> list[Lead]:
        with self._lock:
            return [Lead(**l) for l in self._read()["leads"]]

    def board(self) -> dict[str, list[Lead]]:
        """The pipeline as the workspace drags it: every stage with the leads that
        have reached it, in the stage order `STAGES` declares.

        An empty stage is present with an empty list rather than absent, so a
        column that has never held a lead renders as a column no lead has
        reached, which is what the board shows.
        """

        grouped: dict[str, list[Lead]] = {stage: [] for stage in STAGES}
        for lead in self.leads():
            grouped[lead.stage].append(lead)
        return grouped

    def move(self, lead_id: str, stage: str, actor: str) -> Lead:
        """Move one lead to another stage, writing the move to its activity."""

        if stage not in STAGES:
            raise ValueError(f"stage must be one of {', '.join(STAGES)}")

        with self._lock:
            data = self._read()
            record = next((l for l in data["leads"] if l["id"] == lead_id), None)
            if record is None:
                raise KeyError(f"no lead {lead_id}")
            before = record["stage"]
            if before == stage:
                return Lead(**record)

            record["stage"] = stage
            data["activity"].append(
                asdict(
                    ActivityEntry(
                        id=uuid.uuid4().hex,
                        lead_id=lead_id,
                        at=now_iso(),
                        actor=actor,
                        action="stage",
                        before=before,
                        after=stage,
                    )
                )
            )
            self._write(data)
        return Lead(**record)

    def remove(self, lead_id: str) -> None:
        """Delete a lead and everything that belongs only to it.

        Comps, snapshots and activity are filed under the lead they belong to, so
        deleting the lead removes them with it: a comp left behind pointing at a
        lead that no longer exists is an orphan nothing can reach, and an entry
        with no lead is a record of a change to nothing.
        """

        with self._lock:
            data = self._read()
            remaining = [l for l in data["leads"] if l["id"] != lead_id]
            if len(remaining) == len(data["leads"]):
                raise KeyError(f"no lead {lead_id}")

            data["leads"] = remaining
            data["comps"] = [c for c in data["comps"] if c["lead_id"] != lead_id]
            data["underwriting"] = [s for s in data["underwriting"] if s["lead_id"] != lead_id]
            data["activity"] = [a for a in data["activity"] if a["lead_id"] != lead_id]
            self._write(data)

    # -- comps -------------------------------------------------------------

    def add_comp(self, lead_id: str, address: str, sold_price: float, sold_at: str) -> Comp:
        """Attach one comparable sale to a lead that exists."""

        with self._lock:
            data = self._read()
            if not any(l["id"] == lead_id for l in data["leads"]):
                raise KeyError(f"no lead {lead_id}")
            comp = Comp(
                id=uuid.uuid4().hex,
                lead_id=lead_id,
                address=address,
                sold_price=sold_price,
                sold_at=sold_at,
            )
            data["comps"].append(asdict(comp))
            self._write(data)
        return comp

    def remove_comp(self, lead_id: str, comp_id: str) -> None:
        with self._lock:
            data = self._read()
            remaining = [
                c for c in data["comps"] if not (c["id"] == comp_id and c["lead_id"] == lead_id)
            ]
            if len(remaining) == len(data["comps"]):
                raise KeyError(f"lead {lead_id} has no comp {comp_id}")
            data["comps"] = remaining
            self._write(data)

    def comps(self, lead_id: str) -> list[Comp]:
        """Every comparable sale gathered against one lead.

        The lead's own and only them, read from the `lead_id` each comp carries
        rather than from a list kept somewhere else: one source of truth for what
        a comp belongs to, so an answer cannot disagree with what a delete would
        remove.
        """

        with self._lock:
            return [
                Comp(**c) for c in self._read()["comps"] if c["lead_id"] == lead_id
            ]

    # -- underwriting ------------------------------------------------------

    def underwrite(
        self,
        lead_id: str,
        asking_price: float,
        offer_price: float,
        monthly_rent: float,
        monthly_expenses: float,
        actor: str,
    ) -> UnderwritingSnapshot:
        """Run the calculation once and keep the result.

        Every run is a new snapshot: the record is how "the numbers moved" becomes
        a fact with a date. The actor is stored on the snapshot, so a run the
        operator did not make is distinguishable in the list.
        """

        assumptions = Assumptions(
            asking_price=asking_price,
            offer_price=offer_price,
            monthly_rent=monthly_rent,
            monthly_expenses=monthly_expenses,
        )
        result = underwrite(assumptions)

        with self._lock:
            data = self._read()
            if not any(l["id"] == lead_id for l in data["leads"]):
                raise KeyError(f"no lead {lead_id}")

            snapshot = UnderwritingSnapshot(
                id=uuid.uuid4().hex,
                lead_id=lead_id,
                at=now_iso(),
                actor=actor,
                assumptions=asdict(assumptions),
                annual_noi=result.annual_noi,
                cap_rate=result.cap_rate,
            )
            data["underwriting"].append(asdict(snapshot))
            self._write(data)
        return snapshot

    def snapshots(self, lead_id: str) -> list[UnderwritingSnapshot]:
        """Every snapshot a lead has, oldest first."""

        with self._lock:
            return [
                UnderwritingSnapshot(**s)
                for s in self._read()["underwriting"]
                if s["lead_id"] == lead_id
            ]

    def latest(self, lead_id: str) -> UnderwritingSnapshot | None:
        """The most recent snapshot, or None when the lead has never been run."""

        history = self.snapshots(lead_id)
        return history[-1] if history else None

    def approve(self, lead_id: str, snapshot_id: str, actor: str) -> UnderwritingSnapshot:
        """Record a human's approval of one snapshot.

        Refuses an actor that names a program: approving is a decision, and a
        name that identifies a program has not made one. The refusal is the
        store's, so a second entry point cannot disagree about it. It is raised
        before anything is written, so no activity entry records it and the cause
        is not written anywhere — the caller's 403 is the only record. Making a
        refused approval auditable is a separate requirement.

        A snapshot already approved is refused rather than re-approved: an
        approval is a decision that was made, and letting it be made twice would
        let the record say two people decided the same thing on different days.
        """

        if is_agent(actor):
            raise PermissionError("Approving an underwriting snapshot is human-only.")

        with self._lock:
            data = self._read()
            snapshot = next(
                (
                    s
                    for s in data["underwriting"]
                    if s["id"] == snapshot_id and s["lead_id"] == lead_id
                ),
                None,
            )
            if snapshot is None:
                raise KeyError(f"lead {lead_id} has no snapshot {snapshot_id}")
            if snapshot["approved_by"]:
                raise PermissionError("That snapshot has already been approved.")

            snapshot["approved_by"] = actor
            self._write(data)
        return UnderwritingSnapshot(**snapshot)

    # -- activity ----------------------------------------------------------

    def activity(self, lead_id: str) -> list[ActivityEntry]:
        """Every change recorded for one lead, in order, newest last.

        The lead's own entries, and only them: a return whose scope is wider than
        the lead it was asked about would report changes the caller did not ask
        about, and one narrower would hide changes it did.
        """

        with self._lock:
            return [
                ActivityEntry(**a)
                for a in self._read()["activity"]
                if a["lead_id"] == lead_id
            ]