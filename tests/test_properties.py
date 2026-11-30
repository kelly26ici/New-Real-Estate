"""Tests for the catalogue filter the concierge's search tool runs.

The filter is a predicate over the catalogue's own records, so it is tested
against the real catalogue rather than a hand-written one: a field the filter
reads that the generator never writes makes every listing fail the filter, and a
tool that answers "no matches" to every question is worse than a broken one
because it looks like a working search that found nothing.
"""

from __future__ import annotations

import json
from pathlib import Path

# Must come first: installs the import stubs described in `fake_embeddings`.
import fake_embeddings  # noqa: F401

from ai.tools.properties import load_catalogue, matches, search_properties

CATALOGUE = Path(__file__).resolve().parent.parent / "data" / "properties.json"

# The filters the tool exposes, mapped to the catalogue field each one reads.
FILTER_FIELDS = {"where": ("title", "location", "neighborhood", "type"), "max_price": ("price",), "min_beds": ("bedrooms",)}


def test_catalogue_is_a_list_of_objects() -> None:
    catalogue = load_catalogue(CATALOGUE)

    assert isinstance(catalogue, list)
    assert all(isinstance(listing, dict) for listing in catalogue)


def test_every_filter_reads_a_field_the_catalogue_actually_has() -> None:
    """The predicate's field names must be the generator's field names."""

    catalogue = json.loads(CATALOGUE.read_text(encoding="utf-8"))
    assert catalogue, "the catalogue is empty"
    fields = {field for listing in catalogue for field in listing}

    for name, targets in FILTER_FIELDS.items():
        for field in targets:
            assert field in fields, f"{name} filters on {field}, which no listing has"


def test_a_missing_catalogue_is_a_failure_not_an_empty_result(tmp_path: Path) -> None:
    """An unreadable catalogue must not answer as though nothing matched."""

    missing = tmp_path / "absent.json"

    import pytest

    with pytest.raises(RuntimeError, match="catalogue not found"):
        load_catalogue(missing)


def test_a_malformed_catalogue_is_a_failure(tmp_path: Path) -> None:
    broken = tmp_path / "broken.json"
    broken.write_text("{not an array", encoding="utf-8")

    import pytest

    with pytest.raises(RuntimeError, match="not valid JSON"):
        load_catalogue(broken)


def test_a_catalogue_that_is_not_an_array_is_a_failure(tmp_path: Path) -> None:
    not_list = tmp_path / "object.json"
    not_list.write_text('{"title": "a listing"}', encoding="utf-8")

    import pytest

    with pytest.raises(RuntimeError, match="must be a JSON array"):
        load_catalogue(not_list)


def test_no_filter_matches_everything() -> None:
    catalogue = load_catalogue(CATALOGUE)

    for listing in catalogue:
        assert matches(listing, "", None, None) is True


def test_a_filter_the_caller_omitted_does_not_narrow_the_result() -> None:
    catalogue = load_catalogue(CATALOGUE)
    unpriced = next(l for l in catalogue if l.get("price"))

    assert matches(unpriced, "", None, None) is True
    assert matches(unpriced, "nothing like this", None, None) is False


def test_max_price_excludes_a_more_expensive_listing() -> None:
    catalogue = load_catalogue(CATALOGUE)
    cheap, dear = sorted(catalogue, key=lambda l: l.get("price", 0))[:: len(catalogue) - 1 or 1]

    assert matches(cheap, "", cheap["price"], None) is True
    assert matches(dear, "", cheap["price"], None) is False


def test_min_beds_excludes_a_smaller_listing() -> None:
    catalogue = load_catalogue(CATALOGUE)
    beds = {l.get("bedrooms") for l in catalogue if l.get("bedrooms") is not None}
    assert len(beds) > 1, "the catalogue needs listings of different sizes for this test"

    small, large = sorted(catalogue, key=lambda l: l.get("bedrooms", 0))[0], max(catalogue, key=lambda l: l.get("bedrooms", 0))

    assert matches(small, "", None, small["bedrooms"]) is True
    assert matches(small, "", None, large["bedrooms"]) is False


def test_where_matches_neighbourhood_name_as_well_as_address() -> None:
    catalogue = load_catalogue(CATALOGUE)
    listing = next(l for l in catalogue if l.get("neighborhood"))

    assert matches(listing, listing["neighborhood"], None, None) is True
    assert matches(listing, listing["neighborhood"].replace("-", " ").title(), None, None) is True


def test_search_applies_every_filter_together() -> None:
    catalogue = load_catalogue(CATALOGUE)
    listing = next(l for l in catalogue if l.get("price") and l.get("bedrooms") and l.get("neighborhood"))

    found = search_properties(
        CATALOGUE,
        where=listing["neighborhood"],
        max_price=listing["price"],
        min_beds=listing["bedrooms"],
    )
    assert listing in found


def test_limit_bounds_what_the_model_must_read() -> None:
    found = search_properties(CATALOGUE, "", None, None, limit=3)

    assert len(found) == 3


def test_an_unmatchable_query_returns_an_empty_list_rather_than_raising() -> None:
    found = search_properties(CATALOGUE, where="a place that does not exist")

    assert found == []