"""The concierge HTTP API.

Streams the same NDJSON protocol the Next.js route already emits, so the
browser-side adapter needs no change. Failures are streamed as an error event
with a reason, not as an empty stream: a failed answer must not look like a
successful one that found nothing.
"""

from __future__ import annotations

import json
import re
from collections.abc import AsyncIterator
from dataclasses import asdict
from typing import Annotated

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, field_validator

from ..agents import build_agent, stream_answer
from ..auth.store import AccountError, AccountStore, EmailInUse
from ..config import Settings, settings

# The login form's own rule, restated where the request enters the server: the
# browser validates before posting, and the endpoint validates independently so a
# request made without the form cannot bypass it.
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")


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


class Credentials(BaseModel):
    """An email and a password, as the login and register forms post them.

    The shape is shared because a sign-up and a sign-in ask for exactly the same
    two values, and the same validator applies to both: an email that cannot be
    an address is rejected by the server rather than stored and rejected later.
    """

    email: str = Field(max_length=320)
    password: str = Field(min_length=8, max_length=200)

    @field_validator("email")
    @classmethod
    def looks_like_an_email(cls, value: str) -> str:
        if not EMAIL_RE.match(value.strip()):
            raise ValueError("Enter an email address.")
        return value


class Refresh(BaseModel):
    refresh_token: str = Field(min_length=1)


def create_app(config: Settings | None = None) -> FastAPI:
    """Build the app. The settings and the agent are resolved once at startup so
    a misconfiguration crashes the process here rather than failing per request.

    The settings are passed in rather than read here so a test can point the
    account store at a temporary file: the store is a real file, and a test that
    wrote to the configured one would register accounts in the developer's own
    data directory.
    """

    # The local is deliberately not named `settings`: an assignment makes that
    # name local to the whole function body, so `settings()` on its own
    # right-hand side would read an unbound local.
    loaded: Settings = config or settings()
    agent = build_agent(loaded)
    store = AccountStore(loaded.account_store_path, loaded.signing_key.get_secret_value())

    app = FastAPI(title="Atlas concierge")

    # One error shape for the whole app, decided here rather than per route. The
    # site's own routes already speak `{"ok": false, "error": ...}`
    # (app/api/inquiries/route.ts:10), and the browser's client reads `err.error`
    # (lib/api/client.ts:31), so FastAPI's default `{"detail": ...}` would force
    # the front-end to special-case this server's failures. Rejected input keeps
    # its 422; only the container changes, so the status stays honest.
    @app.exception_handler(RequestValidationError)
    async def rejected_input(_: Request, exc: RequestValidationError) -> JSONResponse:
        first = exc.errors()[0]
        return JSONResponse(
            status_code=422,
            content={"ok": False, "error": first.get("msg", "Check the fields and try again.")},
        )

    @app.exception_handler(HTTPException)
    async def failed_request(_: Request, exc: HTTPException) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content={"ok": False, "error": exc.detail})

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
        return {"status": "ok", "model": loaded.model}

    # -- sign-in -----------------------------------------------------------
    #
    # The store's error text is the response body: the visitor reads the same
    # sentence the store proved, so nothing is reworded or lost in translation.

    @app.post("/api/auth/register")
    async def register(credentials: Credentials) -> dict[str, object]:
        try:
            account, access, refresh = store.register(credentials.email, credentials.password)
        except AccountError as exc:
            raise sign_in_failure(exc) from exc
        return {"account": asdict(account), "access_token": access, "refresh_token": refresh}

    @app.post("/api/auth/login")
    async def login(credentials: Credentials) -> dict[str, object]:
        try:
            account, access, refresh = store.authenticate(credentials.email, credentials.password)
        except AccountError as exc:
            raise sign_in_failure(exc) from exc
        return {"account": asdict(account), "access_token": access, "refresh_token": refresh}

    @app.post("/api/auth/refresh")
    async def refresh(body: Refresh) -> dict[str, str]:
        try:
            access, refresh = store.refresh(body.refresh_token)
        except AccountError as exc:
            raise sign_in_failure(exc) from exc
        return {"access_token": access, "refresh_token": refresh}

    @app.get("/api/auth/session")
    async def session(authorization: Annotated[str, Header(alias="Authorization")] = "") -> dict[str, object]:
        """The account the bearer token names.

        A missing or unparseable `Authorization` header is a request with no
        credential, which is the same rejection as a wrong one: the client is
        anonymous, and the answer does not suggest otherwise.

        The alias is what makes this a header at all: FastAPI maps a bare
        scalar parameter to the query string, which would read a query value that
        never arrives and reject every request with a valid token in the header.
        """

        token = authorization.removeprefix("Bearer ").strip()
        if not token:
            raise HTTPException(status_code=401, detail="Sign in to see your account.")

        try:
            account = store.session(token)
        except AccountError as exc:
            raise sign_in_failure(exc) from exc
        return {"account": asdict(account)}

    @app.post("/api/auth/logout")
    async def logout(body: Refresh) -> dict[str, str]:
        """End the session on the server, so a token the browser kept stops
        working rather than only being forgotten by this client."""

        store.revoke(body.refresh_token)
        return {"status": "signed out"}

    return app


def sign_in_failure(error: AccountError) -> HTTPException:
    """The HTTP status an account error means.

    The store's message travels unchanged; only the code is decided here, once,
    rather than spelled out in four routes that could disagree.
    """

    if isinstance(error, EmailInUse):
        return HTTPException(status_code=409, detail=str(error))
    return HTTPException(status_code=401, detail=str(error))


def main() -> None:
    """Run the server. Config is loaded inside `create_app`, so a bad environment
    fails here before the socket is bound."""

    import uvicorn

    config = settings()
    uvicorn.run(create_app(), host=config.host, port=config.port)


if __name__ == "__main__":
    main()