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
from typing import Annotated, Any

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, field_validator

from ..agents import build_agent, stream_answer
from ..auth.store import (
    Account,
    AccountError,
    AccountStore,
    CredentialBusy,
    CredentialNotFound,
    EmailInUse,
)
from ..auth.webauthn import InvalidCredential, PasskeyChallenge, WebAuthnSettings
from ..config import Settings, settings
from ..leads.store import LeadStore
from ..leads.underwriting import Assumptions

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


class Registration(BaseModel):
    """A completed registration ceremony, as the browser posts it back.

    `challenge` is the base64url challenge bounced back by the authenticator,
    matched against one this process issued. `credential` is the whole
    `PublicKeyCredential.create()` result, handed to the library intact because
    it parses the CBOR attestation object and the COSE key itself.
    """

    credential: dict[str, Any] = Field(min_length=1)
    challenge: str = Field(min_length=1)


class Authentication(BaseModel):
    """A completed sign-in ceremony. The same two values, verified against a
    public key this server already holds."""

    credential: dict[str, Any] = Field(min_length=1)
    challenge: str = Field(min_length=1)


class NewLead(BaseModel):
    """A lead as the workspace's capture form posts it.

    `reference` is the property the lead is for, not an identifier of the lead:
    two people can ask about the same listing, and neither is a duplicate of the
    other.
    """

    name: str = Field(min_length=1, max_length=200)
    reference: str = Field(min_length=1, max_length=200)
    contact: str = Field(min_length=1, max_length=320)
    note: str = ""


class StageChange(BaseModel):
    """The stage a lead is moved to.

    The set of legal values is not restated here: the store refuses anything
    that is not one of the five `STAGES` names, and a second list would be a
    second source of truth for what a stage is.
    """

    stage: str = Field(min_length=1, max_length=50)


class NewComp(BaseModel):
    """A comparable sale, as the workspace's comp form posts it.

    `sold_at` is a date the caller read off the record rather than a timestamp the
    server invents: the sale happened when it happened.
    """

    address: str = Field(min_length=1, max_length=300)
    sold_price: float = Field(gt=0)
    sold_at: str = Field(min_length=1, max_length=40)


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
    # Built here with the same startup discipline as the account store beside it,
    # so a pipeline asked for and not there is a missing file the store can
    # create, not a crash per request.
    leads = LeadStore(loaded.leads_store_path)
    # Built here beside the store for the reason the store is: the deployment is
    # read once at startup, so a passkey ceremony runs against the domain the
    # server actually speaks for rather than one a request could name.
    passkeys = PasskeyChallenge(
        WebAuthnSettings(
            rp_id=loaded.webauthn_rp_id,
            rp_name=loaded.webauthn_rp_name,
            origins=loaded.webauthn_origins,
        )
    )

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

    # -- passkeys -----------------------------------------------------------
    #
    # `options` is returned as a JSON string because that is what the browser's
    # `credentials` API takes: the client passes it straight to
    # `navigator.credentials.create()`, and re-encoding a value that is already
    # JSON is a second parser to get wrong.

    @app.post("/api/auth/webauthn/register/options")
    async def registration_options(
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> dict[str, object]:
        """What the browser needs to create a passkey for the signed-in account.

        A session is required because the credential is bound to an account, and
        a ceremony nobody is signed in for would bind it to nobody. The
        credentials this account already has are excluded, so an authenticator
        holding one of them is told rather than creating a duplicate.
        """

        account = signed_in(store, authorization, "Sign in to add a passkey.")
        options = passkeys.registration_options(
            account.id,
            account.email,
            [credential["credential_id"] for credential in store.credentials(account.id)],
        )
        return {"options": options}

    @app.post("/api/auth/webauthn/register")
    async def registration(
        body: Registration,
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> dict[str, object]:
        """Verify a completed registration and store the credential it produced."""

        account = signed_in(store, authorization, "Sign in to add a passkey.")
        try:
            credential_id, public_key, sign_count = passkeys.verify_registration(
                body.credential, body.challenge, account.id
            )
        except InvalidCredential as exc:
            raise ceremony_failure(exc) from exc

        try:
            store.add_passkey(
                account.id,
                {
                    "credential_id": credential_id,
                    "public_key": public_key,
                    "sign_count": sign_count,
                    # The browser sends no name for the device, so the account gets a
                    # placeholder rather than a credential it cannot tell apart from
                    # the others in the list it sees.
                    "nickname": "This device",
                },
            )
        # A credential id another account already holds is a conflict, not a
        # failed ceremony: the ceremony succeeded, and the store is refusing to
        # store the result. Left uncaught it becomes a 500, which the proxy can
        # only report as "unknown" — so a visitor re-registering a passkey they
        # already have is told it was "refused", which is a different failure.
        except CredentialBusy as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except AccountError as exc:
            raise sign_in_failure(exc) from exc
        return {"status": "registered"}

    @app.post("/api/auth/webauthn/authenticate/options")
    async def authentication_options() -> dict[str, object]:
        """What the browser needs to ask for a passkey.

        No session, and no ids to narrow it to: the authenticator finds the
        credential itself, so a visitor can sign in by passkey alone.
        """

        return {"options": passkeys.authentication_options([])}

    @app.post("/api/auth/webauthn/authenticate")
    async def authentication(body: Authentication) -> dict[str, object]:
        """Verify a completed sign-in and mint the session it asks for."""

        credential_id = (body.credential.get("rawId") or "").strip()
        stored = store.passkey(credential_id)
        if stored is None:
            raise HTTPException(
                status_code=401, detail="That passkey is not registered to an account."
            )

        try:
            verification = passkeys.verify_authentication(
                body.credential,
                body.challenge,
                stored["public_key"],
                stored["sign_count"],
            )
        except InvalidCredential as exc:
            raise ceremony_failure(exc) from exc

        # Minted here rather than by the account the credential names, because
        # the ceremony proves the credential and nothing else: `passkey_sign_in`
        # is the store's own path from a verified credential to a session, and it
        # records the new sign count in the same step.
        account, access, refresh = store.passkey_sign_in(stored["credential_id"], verification)
        return {"account": asdict(account), "access_token": access, "refresh_token": refresh}

    @app.get("/api/auth/webauthn/credentials")
    async def credential_list(
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> dict[str, object]:
        """The credentials the signed-in account holds.

        A session is required, and an anonymous request is refused rather than
        answered with an empty list: "you have no passkeys" is a claim about the
        visitor, and a caller who has not proved who it is has earned neither the
        claim nor the list.
        """

        account = signed_in(store, authorization, "Sign in to see your passkeys.")
        return {"credentials": store.credentials(account.id)}

    @app.delete("/api/auth/webauthn/credentials/{credential_id}")
    async def credential_remove(
        credential_id: str,
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> dict[str, object]:
        """Drop one of the signed-in account's credentials.

        The id is in the path because the thing being removed is the resource
        itself. Ownership is decided by the store, not here: it refuses a
        credential the account does not hold, which is what stops a session from
        removing a credential it never registered — and the refusal names nothing
        about who does hold it.
        """

        account = signed_in(store, authorization, "Sign in to remove a passkey.")
        try:
            store.remove_passkey(account.id, credential_id)
        except CredentialNotFound as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except AccountError as exc:
            raise sign_in_failure(exc) from exc
        return {"status": "removed"}

    # -- lead pipeline -----------------------------------------------------
    #
    # The pipeline is behind the session the passkey routes above established:
    # a lead is a person's contact details and their intent to buy, which is not
    # a public list. `signed_in` is the same one helper the passkey routes use,
    # so what a valid credential means cannot differ between them.
    #
    # An actor that names a program — `x-agent-name` — is recorded on every
    # entry it makes, so a run the operator did not make is distinguishable in
    # the activity log. It is *not* a second identity: it does not gain or lose
    # reach from naming itself, and it cannot approve.

    @app.get("/api/leads/pipeline")
    async def pipeline(authorization: Annotated[str, Header(alias="Authorization")] = "") -> dict[str, object]:
        """The board as the workspace drags it: every stage and the leads in it.

        The session is checked first, before anything is read: an anonymous
        request is refused rather than answered with an empty board, which would
        look like a pipeline with no leads in it.
        """

        signed_in(store, authorization, "Sign in to see the pipeline.")

        columns = leads.board()
        return {
            "stages": list(columns),
            "columns": {stage: [asdict(lead) for lead in found] for stage, found in columns.items()},
        }

    @app.get("/api/leads/{lead_id}")
    async def lead(
        lead_id: str,
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> dict[str, object]:
        signed_in(store, authorization, "Sign in to see this lead.")
        try:
            found = leads.lead(lead_id)
        except KeyError as exc:
            raise not_found(exc) from exc
        return {"lead": asdict(found)}

    @app.get("/api/leads/{lead_id}/activity")
    async def activity(
        lead_id: str,
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> dict[str, object]:
        """Everything that happened to one lead, in order, newest last.

        Only that lead's entries are returned: a request about one lead answered
        with a wider set would report changes the caller did not ask about.
        """

        signed_in(store, authorization, "Sign in to see this lead's activity.")
        try:
            leads.lead(lead_id)
        except KeyError as exc:
            raise not_found(exc) from exc
        return {"activity": [asdict(entry) for entry in leads.activity(lead_id)]}

    # -- writing the pipeline ----------------------------------------------
    #
    # Every one of these names its actor, and every one of them requires a
    # session first. A person is the email their session signed in with; a
    # request that also carries `x-agent-name` records that instead, so a change
    # a program made is distinguishable from a change the operator made. Both are
    # read here, once, so no route can forget either one.

    def acting_on(
        x_agent_name: str,
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> str:
        """The signed-in account's email, or the agent name they asked to act as.

        The session comes first and always: `x-agent-name` names who is acting,
        it does not establish that anyone is. Checking the header first would let
        any caller name an actor without signing in, which is how a request made
        by nobody became a change attributed to somebody.

        Once a session is proven, the header still wins, because a program acting
        on an operator's behalf records the program: that is the name that has to
        appear in the activity log for a reader to know a person did not make the
        call.
        """

        account = signed_in(store, authorization, "Sign in to make this change.")
        if x_agent_name.strip():
            return f"agent:{x_agent_name.strip()}"
        return account.email

    @app.post("/api/leads")
    async def capture_lead(
        body: NewLead,
        x_agent_name: Annotated[str, Header(alias="X-Agent-Name")] = "",
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> dict[str, object]:
        actor = acting_on(x_agent_name, authorization)
        lead = leads.create(
            name=body.name,
            reference=body.reference,
            contact=body.contact,
            note=body.note,
            actor=actor,
        )
        return {"lead": asdict(lead)}

    @app.post("/api/leads/{lead_id}/stage")
    async def move_stage(
        lead_id: str,
        body: StageChange,
        x_agent_name: Annotated[str, Header(alias="X-Agent-Name")] = "",
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> dict[str, object]:
        actor = acting_on(x_agent_name, authorization)
        try:
            lead = leads.move(lead_id, body.stage, actor)
        except KeyError as exc:
            raise not_found(exc) from exc
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        return {"lead": asdict(lead)}

    @app.get("/api/leads/{lead_id}/comps")
    async def comps(
        lead_id: str,
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> dict[str, object]:
        """The comparable sales gathered against one lead.

        The lead's own comps and only them, the same rule `activity` follows: a
        comp belongs to the lead it was gathered against, so a request wider than
        one lead would report evidence about a lead the caller did not ask about.
        """

        signed_in(store, authorization, "Sign in to see this lead's comps.")
        try:
            leads.lead(lead_id)
        except KeyError as exc:
            raise not_found(exc) from exc
        return {"comps": [asdict(comp) for comp in leads.comps(lead_id)]}

    @app.post("/api/leads/{lead_id}/comps")
    async def add_comp(
        lead_id: str,
        body: NewComp,
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> dict[str, object]:
        """Attach one comparable sale to a lead that exists.

        The session is checked rather than an actor taken: a `Comp` carries no
        `actor` field, because a comparable sale is a fact about the market
        rather than a decision somebody made, and inventing a record of who
        gathered it would be a field the shape does not have.
        """

        signed_in(store, authorization, "Sign in to add a comp.")
        try:
            comp = leads.add_comp(lead_id, body.address, body.sold_price, body.sold_at)
        except KeyError as exc:
            raise not_found(exc) from exc
        return {"comp": asdict(comp)}

    @app.delete("/api/leads/{lead_id}/comps/{comp_id}")
    async def remove_comp(
        lead_id: str,
        comp_id: str,
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> dict[str, str]:
        signed_in(store, authorization, "Sign in to change this lead.")
        try:
            leads.remove_comp(lead_id, comp_id)
        except KeyError as exc:
            raise not_found(exc) from exc
        return {"status": "removed"}

    @app.post("/api/leads/{lead_id}/underwrite")
    async def run_underwriting(
        lead_id: str,
        body: Assumptions,
        x_agent_name: Annotated[str, Header(alias="X-Agent-Name")] = "",
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> dict[str, object]:
        """Run the calculation once and keep the result.

        Every run is a new snapshot, so a second run does not overwrite the
        first: "the numbers moved" has to be a fact with a date. An offer of zero
        or a negative rent is refused as a 422 with the name of the assumption at
        fault, because a snapshot that cannot be reproduced is not a record.

        `Assumptions` is the dataclass `ai/leads/underwriting.py` declares rather
        than a second request model, so the values valid to run are decided once,
        by `validated()`, and the endpoint cannot accept one the calculation
        cannot use.
        """

        actor = acting_on(x_agent_name, authorization)
        try:
            snapshot = leads.underwrite(
                lead_id,
                body.asking_price,
                body.offer_price,
                body.monthly_rent,
                body.monthly_expenses,
                actor,
            )
        except KeyError as exc:
            raise not_found(exc) from exc
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        return {"snapshot": asdict(snapshot)}

    @app.get("/api/leads/{lead_id}/underwriting/latest")
    async def latest_snapshot(
        lead_id: str,
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> dict[str, object]:
        signed_in(store, authorization, "Sign in to see this lead's numbers.")
        snapshot = leads.latest(lead_id)
        if snapshot is None:
            return {"snapshot": None}
        return {"snapshot": asdict(snapshot)}

    @app.post("/api/leads/{lead_id}/underwriting/{snapshot_id}/approve")
    async def approve_snapshot(
        lead_id: str,
        snapshot_id: str,
        x_agent_name: Annotated[str, Header(alias="X-Agent-Name")] = "",
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> dict[str, object]:
        """Record a human's approval of one snapshot.

        Refusing an agent is the store's decision, so this route cannot disagree
        with it: it maps the refusal to 403 and leaves the message alone. A
        program that names a program as approving would be the machine deciding,
        which is the thing a snapshot exists to record the answer to.
        """

        actor = acting_on(x_agent_name, authorization)
        try:
            snapshot = leads.approve(lead_id, snapshot_id, actor)
        except KeyError as exc:
            raise not_found(exc) from exc
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc
        return {"snapshot": asdict(snapshot)}

    @app.delete("/api/leads/{lead_id}")
    async def remove_lead(
        lead_id: str,
        authorization: Annotated[str, Header(alias="Authorization")] = "",
    ) -> dict[str, str]:
        signed_in(store, authorization, "Sign in to remove this lead.")
        try:
            leads.remove(lead_id)
        except KeyError as exc:
            raise not_found(exc) from exc
        return {"status": "removed"}

    return app


def signed_in(store: AccountStore, authorization: str, why: str) -> Account:
    """The account a bearer token names, or a 401 naming why not.

    The token is validated by the store rather than here, so a passkey route and
    `/api/auth/session` cannot disagree about what makes a credential valid.
    """

    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(status_code=401, detail=why)

    try:
        return store.session(token)
    except AccountError as exc:
        raise sign_in_failure(exc) from exc


def sign_in_failure(error: AccountError) -> HTTPException:
    """The HTTP status an account error means.

    The store's message travels unchanged; only the code is decided here, once,
    rather than spelled out in four routes that could disagree.
    """

    if isinstance(error, EmailInUse):
        return HTTPException(status_code=409, detail=str(error))
    return HTTPException(status_code=401, detail=str(error))


def ceremony_failure(error: InvalidCredential) -> HTTPException:
    """The HTTP status a refused passkey ceremony means.

    Separate from `sign_in_failure` because a ceremony error is not an account
    error: the visitor is not necessarily signed in, and a challenge this server
    never issued is a request that cannot be a ceremony rather than a credential
    pair that failed. Reusing the account mapper would answer 401, which reads as
    "sign in" to someone who is either already signed in or trying to.
    """

    return HTTPException(status_code=400, detail=str(error))


def not_found(error: KeyError) -> HTTPException:
    """A missing lead, as the 404 the caller can act on.

    `str(KeyError)` quotes its own message, so the first argument is taken
    rather than the exception: a body reading `"no lead abc123"` with its quotes
    visible tells the visitor the server echoed an exception instead of
    explaining what was wrong.
    """

    return HTTPException(status_code=404, detail=str(error.args[0]))


def main() -> None:
    """Run the server. Config is loaded inside `create_app`, so a bad environment
    fails here before the socket is bound."""

    import uvicorn

    config = settings()
    uvicorn.run(create_app(), host=config.host, port=config.port)


if __name__ == "__main__":
    main()