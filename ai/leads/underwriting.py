"""The one calculation an underwriting snapshot records.

A snapshot has to say why it got its numbers, the same way a ranking does: a
figure the operator cannot reproduce by hand is an assertion, not a record. So
the inputs are stored beside the outputs and the arithmetic is declared here in
one place, rather than assembled where the request arrives.

Both derived values are plain enough to check on paper:

- `annual_noi` is twelve months of what is left after the monthly expenses. A
  negative result is a legitimate answer — a property whose costs exceed its rent
  is exactly what an operator needs to see, so it is not an error.
- `cap_rate` is that annual figure against the offer, not the asking price,
  because the offer is what the buyer would actually pay.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Assumptions:
    """The four numbers a run is made from. All are required: an assumption the
    caller omitted is a missing input, and a default filled in here would put a
    value in the record the operator never chose."""

    asking_price: float
    offer_price: float
    monthly_rent: float
    monthly_expenses: float

    def validated(self) -> None:
        """Refuse a run whose inputs cannot produce a real answer.

        An offer of zero makes the cap rate a division by zero, which is not a
        result. Validated here rather than at the endpoint so the store and the
        endpoint cannot disagree about what a runnable assumption is.
        """

        for name in ("asking_price", "offer_price", "monthly_rent", "monthly_expenses"):
            value = getattr(self, name)
            if value <= 0:
                raise ValueError(f"{name} must be greater than zero.")


@dataclass(frozen=True)
class Underwriting:
    """What the assumptions produce. Both values are derived, neither is stored
    independently, so a snapshot's numbers are the assumptions' and nothing
    else's."""

    annual_noi: float
    cap_rate: float


def underwrite(assumptions: Assumptions) -> Underwriting:
    """Annual net operating income, and the rate that income is against the offer."""

    assumptions.validated()
    annual_noi = (assumptions.monthly_rent - assumptions.monthly_expenses) * 12
    return Underwriting(
        annual_noi=annual_noi,
        cap_rate=annual_noi / assumptions.offer_price,
    )