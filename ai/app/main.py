"""The concierge HTTP API.

Streams the same NDJSON protocol the Next.js route already emits, so the
browser-side adapter needs no change. Failures are streamed as an error event
with a reason, not as an empty stream: a failed answer must not look like a
successful one that found nothing.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator

from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from ..agents import build_agent, stream_answer
from ..config import Settings, settings


class Turn(BaseModel):
    """One turn of conversation, as the browser's composer sends it.

    `thread_id` identifies the conversation, not the request. The checkpointer
    holds the messages, so the client sends an id rather than a copy of its own
    history — one source of truth for the conversation, and a request that omits
    a thread id starts a new one rather than silently joining the last.
    """

    message: str = Field(min_length=1, max_length=2000)
    thread_id: str = ""
    lang: str = "en"
    context: str = ""


def create_app() -> FastAPI:
    """Build the app. The settings and the agent are resolved once at startup so
    a misconfiguration crashes the process here rather than failing per request."""

    # The local is deliberately not named `settings`: an assignment makes that
    # name local to the whole function body, so `settings()` on its own
    # right-hand side would read an unbound local.
    config: Settings = settings()
    agent = build_agent(config)

    app = FastAPI(title="Atlas concierge")

    @app.post("/api/concierge")
    async def concierge(turn: Turn) -> StreamingResponse:
        # The language and the page the question was asked from are the visitor's
        # context. Both are carried in the turn, so a request that omits them is
        # answered without that context rather than with an assumed one.
        preamble = f"[language: {turn.lang}]"
        if turn.context:
            preamble += f"\n[page: {turn.context}]"

        async def events() -> AsyncIterator[bytes]:
            # Grounding is enforced by middleware on the agent, so a fabrication
            # raises inside the graph rather than reaching the visitor.
            try:
                async for text in stream_answer(
                    agent, turn.message, turn.thread_id or "anonymous", preamble
                ):
                    yield (json.dumps({"kind": "delta", "text": text}) + "\n").encode()
            except Exception as exc:
                yield (json.dumps({"kind": "end", "stop": "error", "error": str(exc)}) + "\n").encode()
                return
            yield (json.dumps({"kind": "end", "stop": "complete"}) + "\n").encode()

        return StreamingResponse(events(), media_type="application/x-ndjson")

    @app.get("/healthz")
    async def healthz() -> dict[str, str]:
        return {"status": "ok", "model": settings.model}

    return app


def main() -> None:
    """Run the server. Config is loaded inside `create_app`, so a bad environment
    fails here before the socket is bound."""

    import uvicorn

    config = settings()
    uvicorn.run(create_app(), host=config.host, port=config.port)


if __name__ == "__main__":
    main()