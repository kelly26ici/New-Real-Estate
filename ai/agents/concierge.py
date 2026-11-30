"""The concierge agent.

`create_deep_agent` supplies the middleware (planning, filesystem, delegation);
what this module configures is the model, the tool the answer must be grounded
in, and the prompt. The catalogue is read through a tool rather than pasted into
the prompt, so a listing the model never saw cannot be cited and the grounding is
enforced by the graph, not by the prompt asking nicely.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

from deepagents import create_deep_agent

from ..config import Settings
from ..middleware import GroundingMiddleware
from ..models import SYSTEM_PROMPT, create_model
from ..tools.properties import build_search_tool, load_catalogue


def build_agent(settings: Settings):
    """Create the deep agent.

    The grounding middleware is attached here rather than enforced by the prompt,
    so an answer naming a listing the catalogue does not contain fails instead of
    reaching the visitor. There are no approvals to wait for: the only tool is
    read-only and the filesystem tools the deep agent supplies are not used.
    """

    return create_deep_agent(
        model=create_model(settings, streaming=True),
        tools=[build_search_tool(settings.catalogue_path)],
        system_prompt=SYSTEM_PROMPT,
        middleware=[GroundingMiddleware(load_catalogue(settings.catalogue_path))],
        checkpointer=None,
    )


async def stream_answer(
    agent,
    question: str,
    history: list[dict[str, str]],
    preamble: str = "",
) -> AsyncIterator[str]:
    """Yield the answer's text as it is produced.

    `astream_events(version="v3")` is the LangGraph streaming protocol; only
    `on_chat_model_stream` text deltas are forwarded, so a tool call never
    appears in the prose the visitor reads. A chunk that is not a text delta is
    skipped rather than guessed at.
    """

    messages: list[dict[str, str]] = [*history]
    if preamble:
        messages.append({"role": "system", "content": preamble})
    messages.append({"role": "user", "content": question})

    async for event in agent.astream_events(
        {"messages": messages},
        version="v3",
    ):
        if event.get("event") != "on_chat_model_stream":
            continue
        chunk = event.get("data", {}).get("chunk")
        text = getattr(chunk, "content", None)
        if isinstance(text, str) and text:
            yield text


def messages_to_history(messages: list[dict[str, Any]]) -> list[dict[str, str]]:
    """Keep only the roles the provider accepts, in order."""

    out: list[dict[str, str]] = []
    for m in messages:
        role = m.get("role")
        if role not in ("user", "assistant"):
            continue
        content = m.get("content")
        text = content if isinstance(content, str) else ""
        if text.strip():
            out.append({"role": role, "content": text})
    return out