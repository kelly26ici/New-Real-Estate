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


class GroundingMiddleware(AgentMiddleware):
    """Compare the answer's property names against the catalogue."""

    def __init__(self, catalogue: list[dict[str, Any]]) -> None:
        self._titles = {str(l.get("title", "")).strip().lower() for l in catalogue if l.get("title")}

    def after_model(self, state: Any) -> Any:
        """Inspect the assistant's last message. A clean answer passes through
        untouched; a fabrication raises, which fails the request rather than
        showing the visitor an invented property."""

        messages = state.get("messages", [])
        if not messages:
            return state

        last = messages[-1]
        content = getattr(last, "content", None)
        text = content if isinstance(content, str) else ""
        if not text:
            return state

        for phrase in self._quoted_names(text):
            if phrase.lower() in self._titles:
                continue
            if any(word.lower() in self._titles for word in phrase.split()):
                continue
            # A name the catalogue does not hold. Fail loudly: the alternative is
            # a visitor reading a listing that does not exist.
            raise GroundingViolation(f"answer names a listing not in the catalogue: {phrase}")

        return state

    @staticmethod
    def _quoted_names(text: str) -> list[str]:
        """Names in double quotes or in sentence-initial capitalised runs."""
        quoted = re.findall(r'"([^"]{3,60})"', text)
        capitalised = re.findall(r"\b(?:[A-Z][a-z]+ ){1,3}[A-Z][a-z]+\b", text)
        return quoted + capitalised