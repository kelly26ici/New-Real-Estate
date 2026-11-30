"""The rule that a concierge answer may not invent a listing.

The system prompt asks the model to ground its answer; this middleware is what
makes that a guarantee rather than a request. After the model's turn, every
listing named in the answer is checked against the catalogue. A named listing
that the catalogue does not contain fails the whole answer instead of reaching
the visitor as a plausible fabrication.
"""

from __future__ import annotations

import re
from typing import Any

from langchain.agents.middleware import AgentMiddleware


class GroundingViolation(RuntimeError):
    """The answer named a listing the catalogue does not contain."""


def _normalise(name: str) -> str:
    """Fold a name to a comparable form: case, surrounding space and the
    punctuation that varies between prose ("Harbor View Loft") and a catalogue
    title ("Harbour View Loft — 2 bed")."""

    return re.sub(r"[^a-z0-9 ]", " ", name.casefold()).strip()


def _text_of(message: Any) -> str:
    """The message's text.

    `AIMessage.content` is a list of content blocks, not a string, whenever the
    provider returns structured blocks. Reading it as a string yields "" for
    those messages, which would make every check pass without inspecting
    anything — a guard that reports success while doing no work.
    """

    content = getattr(message, "content", "")
    if isinstance(content, str):
        return content
    if not isinstance(content, list):
        return ""
    return " ".join(
        str(block.get("text", ""))
        for block in content
        if isinstance(block, dict) and block.get("type") == "text"
    )


class GroundingMiddleware(AgentMiddleware):
    """Compare the answer's property names against the catalogue.

    Only names the model puts in quotation marks are checked. Capitalised runs of
    words are not used: "the Atlas Concierge" and "Dear Visitor" match that
    shape as readily as a listing does, and a check that fails on ordinary prose
    is worse than none — it turns every correct answer into an error. A model
    that names a listing without quoting it is not caught; that limit is stated
    rather than covered with a second, noisier heuristic.
    """

    def __init__(self, catalogue: list[dict[str, Any]]) -> None:
        self._titles = {
            _normalise(str(l["title"])) for l in catalogue if isinstance(l, dict) and l.get("title")
        }

    def after_model(self, state: Any, runtime: Any) -> dict[str, Any] | None:
        """Inspect the assistant's last message. A clean answer passes through
        untouched; a fabrication raises, which fails the request rather than
        showing the visitor an invented property."""

        messages = state.get("messages", [])
        if not messages:
            return None

        text = _text_of(messages[-1])
        if not text:
            return None

        for phrase in re.findall(r'"([^"]{2,60})"', text):
            name = _normalise(phrase)
            if not name:
                continue
            # Either the whole quoted name is a catalogue title, or a catalogue
            # title sits inside it ("Harbor View Loft — 2 bed" names "Harbor View
            # Loft"). Anything else is a listing the catalogue does not hold.
            if name in self._titles or any(title in name for title in self._titles):
                continue
            # Fail loudly: the alternative is a visitor reading a listing that
            # does not exist.
            raise GroundingViolation(f"answer names a listing not in the catalogue: {phrase}")

        return None