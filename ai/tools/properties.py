"""The catalogue search tool the answerer is grounded in.

A tool rather than a prompt-fed dump: the model cannot cite what it has not been
given, and the query is filtered in code so a listing that does not match a
stated filter is never in the result set. The catalogue is bounded and small, so
filters are applied by scanning it once — no index, no database.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from langchain.tools import tool


def load_catalogue(path: Path) -> list[dict[str, Any]]:
    """Read the catalogue. An unreadable or malformed file is a startup failure,
    not an empty catalogue — an empty list would answer every question with
    "nothing matches", which is a broken answer presented as a real one."""

    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise RuntimeError(f"catalogue not found: {path}") from exc
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"catalogue is not valid JSON: {path}: {exc}") from exc

    if not isinstance(raw, list):
        raise RuntimeError(f"catalogue must be a JSON array: {path}")

    return raw


def matches(listing: dict[str, Any], where: str, max_price: int | None, min_beds: int | None) -> bool:
    """One predicate per filter, so a filter the caller omitted cannot narrow the result."""

    if where:
        haystack = " ".join(
            str(listing.get(field, "")) for field in ("title", "location", "neighborhood", "type")
        ).lower()
        if where.lower() not in haystack:
            return False
    if max_price is not None:
        try:
            if float(listing.get("price", 0)) > max_price:
                return False
        except (TypeError, ValueError):
            return False
    if min_beds is not None:
        try:
            if int(listing.get("bedrooms", 0)) < min_beds:
                return False
        except (TypeError, ValueError):
            return False
    return True


def search_properties(
    catalogue_path: Path,
    where: str = "",
    max_price: int | None = None,
    min_beds: int | None = None,
    limit: int = 4,
) -> list[dict[str, Any]]:
    """Filter the catalogue. `limit` bounds what the model must read."""

    catalogue = load_catalogue(catalogue_path)
    found = [l for l in catalogue if matches(l, where, max_price, min_beds)]
    return found[:limit]


def build_search_tool(catalogue_path: Path):
    """Bind the catalogue path to the tool the agent will call."""

    @tool
    def search_properties_tool(where: str = "", max_price: int | None = None, min_beds: int | None = None) -> str:
        """Search the property catalogue. Returns matching listings as JSON.

        Args:
            where: Optional text matched against title, location, neighbourhood and type.
            max_price: Optional upper bound on price.
            min_beds: Optional minimum bedroom count.
        """
        results = search_properties(catalogue_path, where, max_price, min_beds)
        return json.dumps(results, ensure_ascii=False)

    return search_properties_tool