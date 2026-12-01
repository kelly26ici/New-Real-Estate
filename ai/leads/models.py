"""The lead pipeline's own vocabulary, as data.

The types a request can carry, separate from the store that keeps them: a value
that is not a field of a request model is a schema, and the store reads the same
dicts the endpoints do rather than a second reading.

Three rules are carried by the shapes rather than checked at each call site:

- A child record names its own parent. `Comp`, `ActivityEntry` and
  `UnderwritingSnapshot` each carry a `lead_id`, so a request for one lead's
  history is answered from the record itself, and a deleted lead takes its own
  records with it.
- An approved snapshot's `approved_by` is a person, never a program. The store is
  where that rule is enforced — `approve` refuses an actor that names a program —
  so a snapshot that is approved was approved by a person, and the field says who.
- A stage is one of the five `STAGES` names, and nothing else.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

STAGES = ("new", "contacted", "qualified", "offer", "closed")


@dataclass(frozen=True)
class Lead:
    """One lead. One row, with the stage it has reached and the reference of the
    property it is for."""

    id: str
    name: str
    reference: str
    stage: str
    contact: str
    note: str
    created_at: str


@dataclass(frozen=True)
class ActivityEntry:
    """One change to one lead, with who made it.

    `lead_id` is the field the entry is filed under, the same one `Comp` and
    `UnderwritingSnapshot` carry. Without it an entry could not be answered by a
    request for that lead's history, and a lead deleted with entries still
    pointing at it would leave orphans nothing can reach.

    `actor` is the human the request carried; an underwriting snapshot is
    attributed to the agent that produced it, so a run the operator did not make
    is distinguishable in the log.
    """

    id: str
    lead_id: str
    at: str
    actor: str
    action: str
    before: str | None = None
    after: str | None = None
    detail: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class Comp:
    """A comparable sale attached to one lead's context."""

    id: str
    lead_id: str
    address: str
    sold_price: float
    sold_at: str


@dataclass(frozen=True)
class UnderwritingSnapshot:
    """An immutable record of one run of the calculation.

    Immutability is the point rather than a nuisance: a second run is a new
    snapshot, so "the numbers moved" becomes a fact with a date. `approved_by`
    is set once, by a human, and is never cleared.
    """

    id: str
    lead_id: str
    at: str
    actor: str
    assumptions: dict[str, float]
    annual_noi: float
    cap_rate: float
    approved_by: str | None = None


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def is_agent(actor: str) -> bool:
    """Whether an actor name identifies a program rather than a person.

    One predicate, so the rule "approving is human-only" is decided in exactly one
    place. An agent is a name that says so: the corpus's convention is a
    `x-agent-name` header, and any actor carrying it is an AI actor the store
    refuses to approve under.
    """

    return actor.strip().lower().startswith("agent:")