"""The concierge agent.

`create_deep_agent` supplies the middleware (planning, filesystem, delegation);
what this module configures is the model, the tool the answer must be grounded
in, the prompt, and the checkpointer that holds the conversation. The catalogue
is read through a tool rather than pasted into the prompt, so a listing the
model never saw cannot be cited and the grounding is enforced by the graph, not
by the prompt asking nicely.
"""

from __future__ import annotations

from collections.abc import AsyncIterator

from deepagents import create_deep_agent
from langgraph.checkpoint.memory import MemorySaver

from ..config import Settings
from ..middleware import GroundingMiddleware
from ..models import SYSTEM_PROMPT, create_model
from ..tools.properties import build_search_tool, load_catalogue

# One checkpointer for the process. It is the conversation's store of record: a
# turn's messages are read back from here on the next turn, so the client sends a
# thread id rather than a copy of its own history.
CHECKPOINTER = MemorySaver()


def build_agent(settings: Settings):
    """Create the deep agent.

    The grounding middleware is attached here rather than enforced by the prompt,
    so an answer naming a listing the catalogue does not contain fails instead of
    reaching the visitor. The checkpointer is required for the thread id to mean
    anything: without it every invocation is isolated and the second question of
    a conversation has no memory of the first.
    """

    return create_deep_agent(
        model=create_model(settings, streaming=True),
        tools=[build_search_tool(settings.catalogue_path)],
        system_prompt=SYSTEM_PROMPT,
        middleware=[GroundingMiddleware(load_catalogue(settings.catalogue_path))],
        checkpointer=CHECKPOINTER,
    )


async def stream_answer(
    agent,
    question: str,
    thread_id: str,
    preamble: str = "",
) -> AsyncIterator[str]:
    """Yield the answer's text as it is produced.

    `astream_events(version="v3")` returns a stream object, not a flat iterator
    of event dicts. `stream.messages` is the projection of chat-model output: one
    message stream per model call, and `message.text` yields text deltas only.
    Reading that projection is what keeps a tool call out of the prose the
    visitor reads — a tool call arrives on `stream.tool_calls`, which is never
    iterated here.
    """

    messages: list[dict[str, str]] = []
    if preamble:
        messages.append({"role": "system", "content": preamble})
    messages.append({"role": "user", "content": question})

    stream = await agent.astream_events(
        {"messages": messages},
        version="v3",
        config={"configurable": {"thread_id": thread_id}},
    )

    async for message in stream.messages:
        async for delta in message.text:
            if delta:
                yield delta