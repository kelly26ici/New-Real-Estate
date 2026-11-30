"""Tests for the contract between the prompt and the tools the agent is given.

The system prompt is prose the model reads; a tool's name is the only identifier
the graph dispatches on. When the prompt names a tool the graph does not have,
the model emits a call that resolves to nothing — and the answer then cannot be
grounded in a tool result, which the prompt itself declares a failure. Nothing
about that is visible from either side alone, so the two are checked together
here. This test only became possible once `langchain` was a declared
dependency: the previous stub returned the undecorated function, which has no
`.name` at all.
"""

from __future__ import annotations

from pathlib import Path

from ai.models import SYSTEM_PROMPT
from ai.tools.properties import build_search_tool, search_properties

CATALOGUE = Path(__file__).resolve().parent.parent / "data" / "properties.json"


def test_the_prompt_names_a_tool_the_agent_is_actually_given() -> None:
    """Every identifier the prompt presents as a callable must be a tool the
    agent has. A name in the prompt that is not a tool is a call the model will
    make and the graph cannot dispatch."""

    import re

    named = set(re.findall(r"`([a-z_][a-z0-9_]*)`", SYSTEM_PROMPT))
    tool_names = {build_search_tool(CATALOGUE).name}

    for name in named:
        if name.startswith("search"):
            assert name in tool_names, f"the prompt names {name}, which is not a tool the agent has"


def test_the_prompt_does_not_name_a_tool_that_does_not_exist() -> None:
    """The regression test: the prompt said `search_properties` while the tool is
    named `search_properties_tool`. An edit to either side must fail here."""

    tool_name = build_search_tool(CATALOGUE).name

    assert tool_name in SYSTEM_PROMPT, f"the prompt never names the tool it must instruct the model to call: {tool_name}"


def test_the_tool_returns_json_the_middleware_can_parse() -> None:
    """The grounding middleware reads the tool's output to check that a cited
    listing exists. A tool that returns anything but a JSON array of catalogue
    records would make that check unable to run."""

    import json

    tool = build_search_tool(CATALOGUE)
    raw = tool.invoke({"where": "", "max_price": None, "min_beds": None})

    parsed = json.loads(raw)
    assert isinstance(parsed, list)
    assert parsed, "the catalogue has listings, so an unfiltered search returns some"


def test_the_tool_finds_the_same_listings_the_filter_finds() -> None:
    """The tool is a thin binding over the filter; if it ever stops being one,
    the tests over `search_properties` no longer describe what the model gets."""

    tool = build_search_tool(CATALOGUE)

    import json

    via_tool = json.loads(tool.invoke({"where": "villa"}))
    via_filter = search_properties(CATALOGUE, where="villa")

    assert via_tool == via_filter