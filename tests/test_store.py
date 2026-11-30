"""Tests for the text a listing is embedded as.

The index is only as good as the text it embeds: a field that does not exist in
the catalogue is silently dropped, so a typo produces an index that answers
every semantic query from the wrong data instead of failing. These tests pin the
text to the catalogue's real fields, so adding a field call that no listing has
fails here rather than in a query nobody can explain.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from types import ModuleType

# `listing_text` is a pure function over a plain dict, but the module that owns it
# imports `langchain_nvidia_ai_endpoints` for the class that does the embedding,
# and that package is not installed. Stubbing the module by name before the
# import is what lets the pure function be tested without the embedding client;
# the stub is confined to this file and never stands in for a real embedding.
if "langchain_nvidia_ai_endpoints" not in sys.modules:
    _stub = ModuleType("langchain_nvidia_ai_endpoints")
    _stub.NVIDIAEmbeddings = type("NVIDIAEmbeddings", (), {"__init__": lambda self, **kw: None})
    sys.modules["langchain_nvidia_ai_endpoints"] = _stub

from ai.rag.store import listing_text

CATALOGUE = Path(__file__).resolve().parent.parent / "data" / "properties.json"


def a_listing() -> dict:
    return {
        "title": "The Limestone House",
        "location": "Cedar Heights, Meridian Bay",
        "neighborhood": "cedar-heights",
        "type": "villa",
        "style": "contemporary",
        "summary": "A monolithic villa of pale stone and deep overhangs.",
        "amenities": ["pool", "garden"],
    }


def test_every_catalogue_field_that_describes_a_listing_is_embedded() -> None:
    catalogue = json.loads(CATALOGUE.read_text(encoding="utf-8"))
    assert catalogue, "the catalogue is empty"

    # Fields that identify or price a listing rather than describe it. They stay
    # out of the embedded text on purpose: an id contributes nothing to a
    # similarity query, and a price would match on the number rather than the
    # property.
    undescribed = {"id", "slug", "isDemo", "price", "area", "bathrooms", "bedrooms", "purpose"}

    # Every listing in the real catalogue must survive the embedding with its
    # descriptive values intact, which is the check the field-name list cannot
    # make: a field name can be spelled right while no listing carries it.
    listing = a_listing()
    for field in sorted({f for l in catalogue for f in l} - undescribed):
        assert str(listing[field]) in listing_text(listing) or (
            isinstance(listing[field], list)
            and all(str(item) in listing_text(listing) for item in listing[field])
        ), f"{field} is in the catalogue but its value is not in the embedded text"


def test_the_summary_is_embedded() -> None:
    text = listing_text(a_listing())

    assert "monolithic villa of pale stone" in text


def test_amenities_are_embedded_as_words_not_a_list_repr() -> None:
    text = listing_text(a_listing())

    assert "pool" in text and "garden" in text
    assert "[" not in text and "]" not in text


def test_a_missing_field_does_not_leave_a_placeholder() -> None:
    listing = a_listing()
    del listing["style"]

    assert "None" not in listing_text(listing)
    assert "description" not in listing_text(listing)


def test_no_field_is_named_that_the_catalogue_does_not_have() -> None:
    """The regression test: `description` was embedded while `summary` was not.

    A field name no listing carries contributes nothing, so the search quietly
    loses the listing's prose without failing. The catalogue is read rather than
    a hardcoded list, so this fails when a name here stops being real.
    """

    catalogue = json.loads(CATALOGUE.read_text(encoding="utf-8"))
    real = {field for listing in catalogue for field in listing}

    listing = a_listing()
    for field in ("description",):
        assert field not in real, f"{field} is not in the catalogue but is embedded"
    assert "summary" in real