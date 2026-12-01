"""Tests for the underwriting calculation.

The properties under test are the ones an operator relies on when reading a
snapshot: the numbers are reproducible by hand from the assumptions that are
stored with them, and a set of assumptions that cannot produce a real answer is
refused rather than run anyway.
"""

from __future__ import annotations

import pytest

from ai.leads.underwriting import Assumptions, underwrite


def assumption(**overrides: float) -> Assumptions:
    base = {
        "asking_price": 400000.0,
        "offer_price": 380000.0,
        "monthly_rent": 3000.0,
        "monthly_expenses": 1000.0,
    }
    return Assumptions(**{**base, **overrides})


def test_annual_noi_is_the_year_of_monthly_profit() -> None:
    """Twelve months of what is left after expenses, so the operator can check
    the figure with one multiplication."""

    result = underwrite(assumption())

    assert result.annual_noi == (3000.0 - 1000.0) * 12


def test_cap_rate_is_the_income_against_the_offer() -> None:
    """The offer is what the buyer would pay, so the rate that matters is
    against the offer rather than the asking price."""

    result = underwrite(assumption())

    assert result.cap_rate == pytest.approx(24000.0 / 380000.0)


def test_a_property_that_loses_money_reports_a_negative_income() -> None:
    """Costs above rent is a legitimate answer rather than an error: the operator
    wants to see the number that says the deal does not work."""

    result = underwrite(assumption(monthly_rent=900.0))

    assert result.annual_noi == (900.0 - 1000.0) * 12
    assert result.cap_rate < 0


def test_an_offer_of_zero_is_refused_rather_than_dividing() -> None:
    """An offer of zero makes the cap rate a division by zero, which is not a
    result, so the run is refused instead."""

    with pytest.raises(ValueError, match="offer_price"):
        underwrite(assumption(offer_price=0.0))


def test_a_negative_assumption_is_refused() -> None:
    """A negative rent or a negative expense cannot describe a real property, so
    neither is accepted."""

    with pytest.raises(ValueError, match="monthly_rent"):
        underwrite(assumption(monthly_rent=-1.0))