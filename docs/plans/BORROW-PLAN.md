# Borrow Plan — Every Other Repo's Features Into New-Real-Estate

> Goal: take the features the other 23 repos have that New-Real-Estate does not,
> and land them one checkpoint at a time, each visible in the running app.
>
> Checkpoint = a commit you can open in the browser and see. Done means seen.
> Each checkpoint names the file it proves in `New-Real-Estate`, and the check
> at the bottom is what you run to see it.
>
> **Structure:** checkpoints 1–12 came from the inherited feature matrix;
> 13–22 came from a bottom-up pass over every repo's README plus
> `Real-Estate/requiredSetup.md`. The numbers are not a running order — see
> `Sequence rationale` for the dependency map and `Checkpoint 22` for the four
> claims in this file that still need verifying against the tree.

## Standing facts (established, not to be re-litigated mid-plan)

- **No workflows, no subagents, no task parallelism.** Work is written directly.
- **AI is Python**, `ai/`, on `ChatNVIDIA` with `stepfun-ai/step-5-preview`.
- `ai/` already exists and works (13 files, 585 lines; `pytest tests/ -q` = 47
  passed, 2 warnings, verified this session). One warning is `ChatNVIDIA`
  reporting `stepfun-ai/step-5-preview` as a model of unknown type — inference is
  untested against the live endpoint this session, only the unit tests ran.
- The demo catalogue is **29 listings**, `data/properties.json`, one flat JSON
  array. It is the fixture, not throwaway.
- Secrets stay in `.env.local` (gitignored). Never print, never commit.
- Commit style: one short plain line, no prefix, no bullets, no attribution.

---

## Checkpoint 1 — Concierge runs on the real Python backend

**State:** `ai/` streams NDJSON to nobody. The site ships the local answerer.

**Source:** none — this is wiring what exists.

**The delta:** the frontend's provider path (`lib/api/concierge.ts`
`answerFromProvider`) is a raw `fetch` to a fixed URL with **no tool use and no
grounding enforcement**. The Python agent has both. Point the frontend at the
Python server and the concierge gains tool-calling retrieval and grounding for
free.

**Files**
- `lib/api/concierge.ts` — provider path posts to `CONCIERGE_PROVIDER_URL`, read
  as the concierge's own base. Change the target only when the URL is a
  `…/v1/chat/completions`-style *concierge* Base URL. The Python server's route
  is `POST /api/concierge` and it already speaks the identical NDJSON protocol.
- `.env.example` — document `CONCIERGE_PROVIDER_URL=http://127.0.0.1:8000/api/concierge`
  and note the two paths accept the same three vars.

**Definition of done**
- `isConciergeRemote()` unchanged in shape: it still returns false until all
  three vars are set, so shipping config is untouched.
- Answer arrives token-by-token from `stepfun-ai/step-5-preview` through
  `astream_events(version="v3").stream.messages`.
- A question naming a listing the 29 do not contain fails loudly, per
  `GroundingMiddleware`.
- Cards render from the `cards` event on both paths — no branch in the drawer.

**Check:** run `uvicorn ai.app.main:main --port 8000`, set the three
`CONCIERGE_*` vars, ask the site a question. Tokens stream. A fabricated listing
returns `{"kind":"end","stop":"error"}` and no invented card.

---

## Checkpoint 2 — Saved searches drive the concierge's retrieval

**State:** `app/[lang]/saved-searches/` renders from `searchesStore`
(`lib/store.ts:50`), a `localStorage`-backed store — saved searches survive a
reload, per browser. Nothing carries them to another device, to the concierge,
or to the server.

**Source:** `ai-real-estate-assistant` `routers/saved_searches.py`,
`routers/filter_presets.py` — user-owned named query definitions stored
server-side.

**The delta:** not persistence — that exists. The gap is that a saved search is
two things it never becomes: a *retrieval filter* the concierge understands, and
a *record* any device can read. Atlas already has `conciergeQuery(req.message)`
in `lib/api/concierge.ts` — the reverse direction. Neither side can reuse the
other's parse. One parser, one unit.

Store caveat carried into this checkpoint: `lib/store.ts:38` swallows a
`localStorage` write failure (`catch { /* ignore */ }`), so a save that did not
persist reads as one that did. That is a failure looking like success, and this
checkpoint is where it becomes visible.

**Files**
- `ai/agents/query.py` — `parse_query(text) -> dict` extracting `where`,
  `max_price`, `min_beds`, `purpose`, `type`, and `min_area`, tested against the
  frontend's own vocabulary so a saved search written for the listings page
  works in the concierge.
- `ai/tools/properties.py` — the tool gains `purpose`, `type` and `min_area`
  filters, validated (`purpose` in `{"sale","rent"}`, positive ints). A filter
  the caller omitted must not narrow.
- The agent prompt names the new filters.

**Definition of done**
- `parse_query` is **one** function, unit-tested, used by saved searches and the
  concierge. No second parser anywhere.
- The tool's declared signature matches what the agent prompt can express.

**Check:** save a search from the UI, ask the concierge about it. Same result set
as if the search's own filter form were submitted.

---

## Checkpoint 3 — Ranking explanation under the concierge's cards

**State:** cards render with no statement of why they ranked.

**Source:** `ai-real-estate-assistant` `services/ranking_explainer.py`
(471 lines) — `RankingExplainer.explain_ranking(document, rank, final_score,
query, ...) -> RankingExplanation`. Pure, no session, but it takes a LangChain
`Document`.

**The delta:** the concierge can say *which* listings matched and give no reason
the ordering is the ordering. This is the only borrowed service that explains
itself.

**Files**
- `ai/services/__init__.py`
- `ai/services/explain.py` — `explain(listing, rank, query, score) -> dict` on
  the catalogue's own dict shape (no LangChain `Document`), decomposing the
  score into exact-match, metadata-match and quality components with the weights
  declared at module level.
- The cards event carries `reason` per card.

**Definition of done**
- The weights are one declared set, and `RankingExplanation`'s breakdown is
  observable in the payload — a card that says "match: neighbourhood, beds,
  price" instead of a bare title.
- No ranking term is a magic number repeated in two places.

**Check:** ask "three bed under 4M in Cedar Heights". Each card states which
terms contributed and how much.

---

## Checkpoint 4 — Buyer memory: what the buyer said, kept across turns

**State:** each request carries up to six remembered turns from the *client*
(`lib/api/concierge.ts`, `MAX_TURN`). Nothing durable, and the client can edit
it.

**Source:** `ai-real-estate-assistant` `services/buyer_memory_service.py`
(221 lines) — `BuyerMemoryService` owns every read/write of the buyer's memory.
It is session-bound (takes an `AsyncSession`), so **only the fact kinds, the
closed vocabulary and the steering rule are borrowed** — the part that is pure.
Also `services/personalization_service.py` `DeclaredPreferences` (a dataclass,
no session): budget, ruled-out areas, liked features, liked/disliked listing
ids.

**The delta:** a buyer who says "no pool" and "under 4M" must still hear that on
the next turn, from memory rather than a transcript the client holds. And
`ruled_out_areas` removes an area *outright* — that is retrieval logic today's
keyword filter cannot express.

**Files**
- `ai/services/__init__.py` → `ai/services/memory.py`
  - `VALID_KINDS` (`budget`, `ruled_out_area`, `liked`, `disliked`,
    `requirement`, `note`), `VALID_SOURCES` (`chat`, `manual`, `derived`),
    `STEERING_KINDS` (`budget`, `ruled_out_area`, `disliked`) — the closed sets
    and the steering rule, verbatim.
  - `DeclaredPreferences.from_facts(facts)` and `.excludes_property(listing)`,
    `.is_liked_listing(listing)`, `.liked_boost(listing)` on the catalogue dict.
  - `extract_facts(text) -> list[Fact]` — budget parsing, place sequences, liked
    and disliked ids. Negation must be masked (`_mask_negation`) before a budget
    is read or "under 4M" reads as "4M".
- `ai/agents/concierge.py` — memory is a per-`thread_id` store; the steering
  facts are injected into the retrieval, not pasted in the prompt.
- `ai/tools/properties.py` — `matches()` consults the steering facts.

**Definition of done**
- Memory persists per `thread_id` across turns server-side. The client's own
  history stays optional.
- A ruled-out area cannot appear in a result, at the tool level.
- A like boosts that listing; a dislike removes it.

**Check:** turn 1 "no pool, under 4M". Turn 2 "anything else?" — no pooling
listing, and no listing above 4M, with no repetition in turn 2's prompt.

---

## Checkpoint 5 — Lead capture: real lead, real destination

**State:** `lib/api/inquiries.ts` already has the remote branch. The lead goes
nowhere real.

**Source:** `ai-real-estate-assistant` `routers/leads.py`,
`services/lead_scoring.py` (1047 lines) — `ScoringFactors`, `ScoreBreakdown`,
`LeadScoringEngine._calculate_engagement_score/_intent_score/
_search_activity_score`, `priority_tier`. The **engine** is session-bound; the
**scoring factor decomposition and the tier ladder** are the borrowable part.

**The delta:** Atlas's lead forms write a demo reference. A lead that is scored
when it arrives gives the landlord dashboard something to sort by. This is also
the highest-value-per-hour item in the whole plan — no schema, no migration.

**Files**
- `ai/app/main.py` — `POST /api/leads` accepting `name`, `email`, `message`,
  `listing`, `intent` (bounded enum), and returning
  `{ok, reference, score, tier}`. **Written to `.env.local`-configured
  `LEAD_WEBHOOK_URL` only.** No lead is stored in the repo; it leaves for its
  destination immediately and is never read back through an unauthenticated path
  (the control `ai-real-estate-assistant/apps/api/api/routers/leads.py:58-85`
  exists because that repo got it wrong — copy the control, not the mistake).
- `ai/services/lead.py` — the factor decomposition, the 0–100 scale, and the
  tier ladder (`hot`, `warm`, `cold`) as a pure function of the request.
- `lib/api/inquiries.ts` — the remote branch points at it.
- The three lead forms gain the score in their success copy.

**Definition of done**
- A lead submitted with no webhook configured fails loudly at startup, not at
  submit. **The absence of a webhook is a configuration error, not a silent
  no-op, and never a fallback to the demo path.**
- The reference is generated server-side and quoted back to the visitor.
- Scoring is a pure function: same input, same score, in a test.

**Check:** submit a form with a webhook pointed at a local receiver. It arrives
with a score. Point the webhook at nothing — startup refuses.

---

## Checkpoint 6 — Admin: the dashboard reads real data

**State:** `components/admin/` is six files — `AdminView` (78 lines),
`AdminProperties` (234), `AdminSections` (218), `AdminUi` (268), `Tabs` (56) and
`app/[lang]/admin/page.tsx` (18) — and the read path is already real.
`AdminView.tsx` fetches properties, neighborhoods, agents and developments in one
`useAsync`, renders nine sections, shows a `role="alert"` error state with a retry
that bumps a reload counter, and keeps an in-memory edits layer over the loaded
data with "no effects, no persistence". **The earlier revision of this plan said
"five files, all with no data source", which was false** — it was written from the
inherited feature matrix rather than from the file. The delta below is the write
path and the lead table; the loading it already does is not work to redo.

**Source:** Atlas's own `AdminView` structure + `rentnest-api`'s
module-per-domain × schema-per-domain layout (the layout only, not the
framework), and `ai-real-estate-assistant`'s `routers/admin.py` +
`agent_analytics.py` for what an admin surface reports.

**The delta:** the admin exists and shows nothing. It needs the leads checkpoint
5 produces and the listings that already exist. **It does not need a database.**
The catalogue is one 25 KB JSON file and the lead destination is a webhook —
both readable in-process.

**Files**
- `ai/app/main.py` — `GET /api/admin/leads`, `GET /api/admin/stats` behind a
  bearer token from `ADMIN_TOKEN` in env, 404 on wrong token (not 403 — the
  resource must not be confirmed to exist).
- The admin components switch the *write* path from the in-memory edits layer to
  `remoteGet`/`remotePost` against those endpoints. The read path stays as it is.
- `app/[lang]/admin/page.tsx` gains the leads table and the stats row, styled
  **from Atlas's own tokens only** — `--color-*`, existing classes, no new
  colour, font, radius, shadow or spacing literal.

**Definition of done**
- Admin requires a token. No demo-identity path, no anonymous access, no
  `X-Session-ID`-style self-asserted role.
- Numbers are real, and a data failure is an error the admin sees rather than a
  heading rendering over empty rows.
- Visual diff against baseline is **zero** except the new admin rows.

**Check:** open `/admin` with no token → 404. With token → the leads table is
populated from the leads checkpoint 5 wrote, sorted by tier.

---

## Checkpoint 7 — Underwriting: the corpus's best asset, on the money surface

**State:** one mortgage calculator. No underwriting anywhere.

**Source:** `Real-Estate/packages/underwriting` — `screenComps`, `adjustComp`,
`computeArv`, `computeOffer`, `profitAtPrice`, `estimateTransactionCosts`,
`equity`, `analyzeRental`, `analyzeSubjectTo`, `analyzeSellerCarry`,
`estimateRehab`, `rankStrategies`, `monthlyPayment`, `remainingBalance`,
`paymentForTerms`. Zero runtime deps, 582 lines of shipped tests.

**The delta:** Atlas's whole financial surface is a mortgage calculator. This is
a genuine investment tool, and it is **pure arithmetic** — every function is
deterministic and testable with no I/O, which makes it the safest borrow in the
plan.

**Files**
- `ai/finance/__init__.py`
- `ai/finance/comps.py` — `screen_comps`, `adjust_comp`, `compute_arv`. Time
  adjustment at market drift, fractional sqft transfer, per-bed/per-bath
  adjustments, condition normalisation, weight from distance × recency × size
  similarity. **ARV is a weighted average of adjusted $/sqft, not adjusted
  price** — a size outlier cannot drag the set.
- `ai/finance/offer.py` — `compute_offer`, `profit_at_price`,
  `estimate_transaction_costs`, `equity`.
- `ai/finance/rental.py` — `analyze_rental`, `analyze_subject_to`,
  `analyze_seller_carry`.
- `ai/finance/rehab.py` — `estimate_rehab` with the market-config override.
- `ai/finance/strategy.py` — `rank_strategies` over `STRATEGY_IDS` with
  `NEUTRAL_SELLER` as the seller-context preseed.
- `tests/` — the TypeScript tests are the spec; each becomes a Pytest case with
  the same expected values. Watch the currency and rounding conventions on port.

**Definition of done**
- Every function's expected value comes from the reference tests, not from what
  the port returns. Where the port disagrees, the disagreement is the bug.
- The reference implementation's tests are the acceptance criteria, run first,
  before the port is written.

**Check:** run the ported tests. 582 lines of arithmetic pass with identical
numbers. Then `/finance` renders `compute_offer` for a real listing.

---

## Checkpoint 8 — Citations: every concierge answer names its evidence

**State:** grounding is a *check* that the answer named a real listing. There is
no citation object.

**Source:** `ai-real-estate-assistant` `services/citation_service.py`
(476 lines) — `CitationService` with `extract_source_type`, `calculate_confidence`
(thresholds 0.8/0.5), `generate_citation_hash`, `deduplicate_citations`,
`validate_citation`, `format_citation`, `extract_content_snippet`,
`process_citations`, `calculate_citation_stats`. **Pure — no session.**

**The delta:** today a concierge answer's prose cannot be traced to a listing
beyond the card. This is what makes the concierge defensible.

**Files**
- `ai/services/citations.py` — the service on the catalogue dict; the three
  confidence levels, the hash per citation, dedup by hash, and a citation shape
  the `cards` event carries per card (`{source_type, confidence, snippet}`).
- The concierge prompt requires the citation id, and grounding is extended to
  check citations exist for each card.

**Definition of done**
- Every card the concierge returns carries a citation with a confidence level and
  a snippet taken from the listing's own text.
- A citation pointing at a listing id outside the 29 fails the answer.

**Check:** ask for listings. Each card names the field its evidence came from.

---

## Checkpoint 9 — Price history and anomaly surfacing

**State:** prices are static values in `data/properties.json`. Nothing records a
change.

**Source:** `ai-real-estate-assistant`
`services/price_snapshot_service.py` (176 lines, `__init__` takes nothing — pure
class, session-free) and `services/anomaly_service.py` / `AnomalyDetector`.

**The delta:** no listing can show its own history, so a price drop is invisible
and "the market moved" is unprovable.

**Files**
- `ai/services/prices.py` — snapshot shape `{listing_id, price, captured_at,
  source}`; a JSONL append-only log under `data/prices/`. **`.gitignore` does not
  yet cover that path** (it covers `.env*` with `!.env.example`, and Python
  artefacts — read the file, nothing else). So this checkpoint must add
  `data/prices/` to `.gitignore` in the same commit: a locally written price log
  is generated state, and committing it would publish it.
- Anomaly detection on a new snapshot: a change beyond a declared percentage
  raises a record. The threshold is declared once.
- The listing page gains a "price changed" marker from the last snapshot.

**Definition of done**
- Appends are the only write, so a crash mid-write cannot corrupt history.
- The anomaly threshold is one constant, and the anomaly report names the
  listing, the old and new price, and the delta.

**Check:** change one price in the catalogue, restart, run the snapshot. The
listing page shows the drop.

---

## Checkpoint 10 — Personalization from behaviour

**State:** no behavioural signal is recorded or used.

**Source:** `services/personalization_service.py` — the **pure helpers only**:
`_parse_budget`, `_budget_side`, `_currency_of`, `_scale_amount`,
`_is_range_fragment`, `DeclaredPreferences.is_active/excludes_property/
liked_boost`. The `PersonalizationService.__init__` takes a session and is not
borrowed.

**The delta:** `DeclaredPreferences.liked_boost` is the only ranking signal that
reflects what a buyer actually engaged with, and it composes with checkpoint 3's
explanation.

**Files**
- `ai/services/personalisation.py` — the parsers, on catalogue dicts.
- The concierge's retrieval consults it, alongside checkpoint 4's steering facts.
- Checkpoint 3's explanation gains a `personalization` component so a boosted
  listing says it was boosted.

**Definition of done**
- The two preference sources (declared facts, behavioural likes) meet at one
  scoring path, not two competing ones.
- A listing with no engagement is not penalised — a boost is a boost, and absence
  of a signal is not a negative signal.

**Check:** dislike a listing, ask again. It is absent; the explanation for a
surviving card names the boost.

---

## Checkpoint 11 — Source real verification assertions for the `verified` badge

**State:** the contract and the gate are both already correct.
`lib/api/types.ts:109-110` declares `verified?: boolean` with the comment "Only
render a 'verified' badge when this is true (demo data never sets it)", and
`PropertyBits.tsx:59,67` gates the badge on `p.verified &&`. **0 of the 29
listings carry the field, and none are `verified: true`** — so the badge is dead
code that never renders, not a false claim.

**Source:** `ai-real-estate-assistant`'s `services/audit_service.py` for the log
a verification assertion leaves.

**The delta:** nothing in this plan can invent an assertion that did not happen.
The work is the *provenance* — an assertion must be recorded somewhere real, and
the field must be populated from that record. Until then, absence is the honest
value and is what already ships. **Do not set `verified` in the demo fixture to
make the badge appear: a badge with no assertion behind it is a claim presented
as fact.** If no assertion source is available this week, this checkpoint is
skipped, not faked — the badge staying absent is correct.

**Files**
- The catalogue gains `verified` only for listings with a recorded assertion;
  the field stays absent elsewhere.
- The admin gains a verification queue that lists both states (asserted,
  unasserted), so the gap is visible rather than implied.

**Definition of done**
- Badge count equals assertion count, exactly, and every assertion points at a
  record. `isDemo: true` never implies `verified: true`.
- If no assertion source exists, the checkpoint is reported as not-done, and the
  badge remains absent.

**Check:** the badge shows only where the record exists. Compare the count of
badges to the count of assertions — they must be equal, or both zero.

---

## Checkpoint 12 — Dashboard route group: one layout for the authenticated surfaces

**State:** `/admin`, `/login` and `/account` sit in the same tree as marketing
routes and render demos.

**Source:** `prop-pulse`'s route-group split — the **idea only**: authenticated
routes get their own layout, middleware boundary and cache behaviour. Not
prop-pulse's visuals, and not its layout placement (Atlas's root layout is
`app/[lang]/layout.tsx`; a group outside `[lang]` inherits nothing and renders
unstyled).

**The delta:** marketing routes are public with a marketing cache; admin and
account must not be. One boundary instead of per-page intent.

**Files**
- `app/[lang]/admin/layout.tsx` — 11 lines, same shape as any existing route
  layout, tokens only.
- The token check lives in one place — the layout — not repeated per page.

**Definition of done**
- An unauthenticated request to `/admin` or `/account` redirects, decided once,
  before any component renders.
- The marketing layout is untouched and the visual diff is zero.

**Check:** visit `/admin` signed out. Redirect. Sign in backward. Same page, same
appearance.

---

## Deep-dive additions — checkpoints 13–22

Checkpoints 1–12 above were written from the inherited feature matrix. They were
incomplete: an entire platform in `Real-Estate/` was reduced to "the underwriting
package", and the richest single feature source — `EstateWise`'s README — was read
only in fragments. **13–22 are the result of a bottom-up pass over every repo's
own README plus `Real-Estate/requiredSetup.md`** (that repo has no README, so the
setup document is the only description of it and it describes a whole product).

Numbers 1–12 are unchanged and stay in the file. The order is **not** sequential:
checkpoint 13 (auth) must land *before* checkpoint 6 and checkpoint 12, both of
which already assume a token exists. The table at the bottom states each one's
place, and every row that must move earlier says so.

Two rules cut across all of them, borrowed as disciplines rather than features:

- **A factor that cannot be measured carries no number, and the card shows a
  dash — never a zero** (`ai-real-estate-assistant`'s neighbourhood index). A zero
  is a claim about a value that was never measured.
- **A green build proves the transport, not the model** (same repo). The Python
  suite proves config, validation and the NDJSON contract. Whether
  `stepfun-ai/step-5-preview` answers is a separate, opt-in, live proof whose mock
  cannot pass by construction.

---

## Checkpoint 13 — Real auth: the account surface stops pretending

**State:** `components/account/LoginView.tsx:52` reads
`// Simulated: nothing is sent, nothing is stored.` A visitor who submits valid
credentials is shown a green tick and a link to `/account`. Nothing was sent,
nothing was stored, and nothing distinguishes that outcome from a real sign-in.
**This is a failure presented as a success, which is the one thing the rules
forbid outright.** Register and forgot-password take the same `setTimeout` path.
There is no user record anywhere in the project.

**Source:** `ai-real-estate-assistant`'s auth *shape* — Google sign-in with
`state` and PKCE, the session in an httpOnly cookie, JWT refresh **rotation**, and
GDPR consent captured at registration. The mechanism reference is
`Real-Estate-Website/backend/middleware/authMiddleware.js`, which pins `HS256`
rather than trusting the token's own header, and carries an `sv` session-version
claim (lines 33 and 79) so bumping one column revokes every outstanding token.
BuildEstate's short-lived access token + httpOnly refresh cookie is the same idea.

Not copied: `ai-real-estate-assistant`'s `require_role` (dead code, imported by
nothing) and its demo-env path where an anonymous caller receives the admin
identity through a self-asserted `X-Session-ID`. Not copied: AlphaEstate's
bypass. See *What is deliberately not borrowed*.

**The delta:** the site already has an operator story — checkpoint 6's
`ADMIN_TOKEN` — and no visitor story at all. This is the visitor story, and it is
the prerequisite for checkpoints 6 and 12 rather than a feature beside them.

**Files**
- `ai/auth/__init__.py`
- `ai/auth/tokens.py` — issue/verify with `HS256` pinned, an `sv` claim, and a
  declared expiry. Verification of a token whose header names another algorithm
  fails.
- `ai/auth/passwords.py` — hash and verify. The digest never appears in a
  response or a log.
- `ai/app/main.py` — `POST /api/auth/register`, `/login`, `/logout`, `/refresh`,
  `GET /api/auth/session`.
- `lib/api/auth.ts` — the browser-side client, talking only to our own routes.
- `components/account/LoginView.tsx` — the simulated branch is **deleted**, not
  gated. The form posts; a rejected credential is an error the visitor reads.
- User records live in `data/users/`, an append-only JSON file, **added to
  `.gitignore` in the same commit**. The standing fact is one JSON catalogue and
  no second database; this follows the same rule as checkpoint 9's price log.

**Definition of done**
- A wrong password is a visible error. A right one is a session the server can
  verify. Neither is silent, and neither path returns the same response.
- Presenting an already-used refresh token fails. Rotation is the point.
- No plaintext password is stored, and the digest is not printable from any
  response body.
- `// Simulated` no longer appears in the file.

**Check:** register, log out, log back in, reload — still signed in. Tamper with
the cookie — signed out. Submit a wrong password — an error, not a tick.

---

## Checkpoint 14 — Passkeys: sign in without a password

**State:** a password is the only factor, and the only credential store is the one
checkpoint 13 creates.

**Source:** `EstateWise-Chapel-Hill-Chatbot`'s README — WebAuthn with **conditional
UI in the login email field** plus an explicit "Sign in with a passkey" button,
multiple passkeys per account, and rename/remove from the profile page. Its env
block names `WEBAUTHN_RP_ID`, `WEBAUTHN_RP_NAME` and `WEBAUTHN_ORIGINS`, with the
note that RP_ID is the **frontend's** effective domain — the single most common
WebAuthn misconfiguration, and the reason the value comes from configuration
rather than from the request.

**The delta:** removing the password from the *login path* without removing the
account. The password path keeps working; this is an addition.

**Files**
- `ai/auth/webauthn.py` — the registration and authentication ceremonies, the
  challenge store, and `rp_id` read from env.
- `app/api/auth/webauthn/` — Next.js route handlers proxying the ceremony, because
  the browser must reach a same-origin endpoint.
- `components/account/LoginView.tsx` — the passkey button and the conditional-UI
  hook on the email field.
- `components/account/AccountView.tsx` — the credential list with rename/remove.

**Definition of done**
- `rp_id` comes from `WEBAUTHN_RP_ID`. An unset or mismatched origin fails the
  ceremony loudly rather than silently falling back to a password.
- Multiple credentials per account; removing one leaves the others working.
- The password path still works after a passkey exists.

**Check:** register a passkey against `localhost`, sign out, sign in with it.
Remove it, sign in with the password.

**Status (2026-12-01):** the code is in place and the server-side checks are
covered by `tests/test_auth_webauthn.py`. The browser ceremony is written but has
not run, because the dev server cannot serve the login page at all — `/en/login`
returns 500. The cause is not the passkey code: Next 16's static-generation
workers died twice under memory pressure, and Next cached a per-route "Failed to
generate static paths", so `/en`, `/en/login`, `/faq`, `/about`, `/contact`,
`/sell` and `/buy` all 500 while `/en/account` and `/en/properties` (cached before
the deaths) still return 200. `GET /en/login 200` appears in the dev log *after* a
worker death, which proves the route renders and the failure is cache poisoning.
Fix: restart `next dev -p 3000` and clear `.next/dev/cache`. The recurring cause
is 4 cores, 7.9 GB RAM, `cacheComponents: true` plus `partialPrefetching: true`,
and a 411 MB Turbopack cache against Node's 2096 MB heap ceiling.

---

## Checkpoint 15 — The operator console: an acquisitions workspace, not a forms page

**State:** `/admin` is a tabbed data editor over the demo catalogue, with a red
banner and no identity, and `components/concierge/Concierge.tsx` (244 lines) is a
separate, legacy chat surface the assistant-ui thread does not use.

**Source:** `Real-Estate/` — **this is the single largest miss of checkpoints
1–12.** The repo has no README, so the only document describing it is
`requiredSetup.md`, and it describes a whole platform, not a library:
`frontend/` (Next.js 16, React 19, Tailwind 4, GSAP + Lenis, three.js —
cinematic landing plus a `/dashboard` console, Node 24, port 3000) and `backend/`
(Express 5 + MongoDB + a BullMQ orchestrator worker, port 4000). Console state
persists in `localStorage` under `acquire.console.v1` with a "Reset demo" action.

**The delta:** `requiredSetup.md`'s manual checks name console behaviours Atlas
does not have and the corpus's other consoles do not either: a clock in the ops
bar that ticks, an agent activity feed that appends, cards that **drag between
stages**, a `Cmd/Ctrl+K` palette over the whole console, a per-lead stage
stepper, and Gate 1 Release/Hold writing to that same activity feed. Atlas's admin
is a table editor. This is a workspace where the operator works.

Borrowed as **interface**, not as stack: Express, MongoDB, BullMQ and the
`acquire.console.v1` layout are not ported. What is ported is that the console
*has* these behaviours and the operator can see each one happen.

**Files**
- `components/workspace/` — `OpsBar.tsx` (clock, agent presence, palette trigger),
  `AgentFeed.tsx`, `PipelineBoard.tsx` (drag between stage columns), `Palette.tsx`.
- `app/[lang]/workspace/page.tsx` — the route, reachable only through 13's session.
- Drag-and-drop from Atlas's own tokens only. No new colour, font, radius, shadow
  or spacing literal — check the diff against `globals.css` and reject any that is
  not already a `--color-*` value or an existing class.
- The legacy `components/concierge/Concierge.tsx` is **not** deleted in this
  checkpoint; it needs separate approval and is listed as a follow-up.

**Definition of done**
- Dragging a card between two stage columns moves it, and the move survives a
  reload — because the board reads `GET /api/leads/pipeline` and the move is
  `POST /api/leads/:id/stage`, so the server is the source of truth. There is no
  workspace store in `lib/store.ts`: a second copy of the board in the browser
  would be a value that can disagree with the lead's own history.
- Every state change appends one line to the lead's activity, naming what
  changed, read back through `GET /api/leads/:id/activity`.
- The palette opens on `Cmd/Ctrl+K` and its actions are the same ones the buttons
  perform — no palette-only capability, and no capability missing from the
  palette. An action exists only if the server has an endpoint that performs it:
  seeding or resetting the board would write a store the board no longer reads.
- Visual diff against baseline is zero except the workspace itself.

**Check:** open `/workspace`, drag a card, press `Cmd/Ctrl+K`, run an action.
Reload. The board shows the moved card and the feed shows the entry for it.

---

## Checkpoint 16 — The acquire pipeline: leads with stages, comps and versioned underwriting

**State:** a lead is one row (checkpoint 5). It has no stage, no history, no
comparable sales, and no underwriting record that can be versioned or approved.

**Source:** `Real-Estate/requiredSetup.md`'s endpoint list — the shape this plan
reduces to its essentials: `POST /api/leads`, `GET /api/leads/pipeline`,
`GET|PATCH|DELETE /api/leads/:id`, `POST /api/leads/:id/stage`, `/restore`,
`/requeue`, `GET /api/leads/:id/activity`, `GET|POST /api/leads/:id/comps`,
`PATCH|DELETE /api/leads/:id/comps/:compId`, `POST /api/leads/:id/underwrite`,
`GET /api/leads/:id/underwriting/latest`,
`POST /api/leads/:id/underwriting/:snapshotId/approve`. Its headers before auth
are `X-Org-Slug`, `X-User-Id` and `X-Agent-Name` — where `X-Agent-Name` names an
AI actor and **overrides the user**. Its one security rule: the approve endpoint
is **human only**.

**The delta:** the pipeline stage is the unit the workspace drags, and the
versioned underwriting snapshot is what makes "the numbers moved" a fact with a
date rather than an assertion. Two things here are load-bearing for the rules:

- **The approve endpoint rejects an AI actor.** An underwriting snapshot is a
  calculation; approving it is a decision. The endpoint that records the decision
  must not accept a name that identifies a program.
- **Comps are attached per lead and survivable.** A comp belongs to a lead's
  context, so deleting a lead does not silently orphan it.

**Files**
- `ai/app/main.py` — the pipeline endpoints behind 13's identity, reading and
  writing the JSON store from checkpoints 5 and 15.
- `ai/models.py` — `Stage`, `ActivityEntry`, `Comp`, `UnderwritingSnapshot`
  (immutable once written), with `approved_by` non-null on an approved snapshot.
- `app/api/leads/` — Next.js handlers, thin, forwarding to the Python service.
- The workspace board from checkpoint 15 reads `GET /api/leads/pipeline`.

**Definition of done**
- A stage change writes one activity entry with actor, before, after and time.
- An underwriting snapshot cannot be edited. A second run is a new snapshot.
- `POST …/approve` with `X-Agent-Name` set is refused with 403 and a body naming
  the rule; a human actor with a session succeeds and the snapshot says who
  approved it. **The refusal is not recorded anywhere** — `store.approve` raises
  before writing, no activity entry is appended for a refused approval, and no
  application log names it. Only uvicorn's access log records the 403, the same
  as any other refused request. Making a refused approval auditable is a separate
  requirement, not a passing line of this one.
- `GET /api/leads/:id/activity` returns the lead's own entries, in order.

**Check:** move a lead through three stages in the workspace; read the activity.
Run underwriting twice; confirm two snapshots and one `latest`. Try to approve as
an agent — refused with 403. Approve as the signed-in human — the snapshot's
`approved_by` names them.

Verified 2026-12-02 against the running server: 4 ordered entries
(`captured`, then `new→contacted`, `contacted→qualified`, `qualified→offer`), two
distinct snapshots with `latest` naming the second, agent approval refused with
`{"ok":false,"error":"Approving an underwriting snapshot is human-only."}`, and
human approval recorded as `workspace-probe@example.com`.

---

## Checkpoint 17 — Deal Analyzer: the scorecard EstateWise proves operators want

**State:** one mortgage calculator. No scorecard, no sensitivity, no projection.

**Source:** `EstateWise-Chapel-Hill-Chatbot`'s README — a dedicated `/analyzer`
route with a scorecard, factor breakdowns (property, financing, income
assumptions, operating expenses, growth and targets), a monthly breakdown,
sensitivity, projection, risk and action plans, and colour-coded scores. This
compounds with checkpoint 7: the arithmetic already lands there, and this is the
surface that presents it.

**The delta:** a score with no breakdown is an assertion. The README's structure
is the answer to "why did it get that number", which is the same question
checkpoint 3 answers for retrieval. One explanation component, two surfaces.

Also borrowed from the same README, because it is a rule and not a feature:
**Mortgage & Affordability tools as calculator-cards on the money surface**, each
stating its own inputs.

**Files**
- `ai/services/deal.py` — scorecard composition over `ai/finance/*` from
  checkpoint 7: `score(listing, assumptions) -> {score, factors}`. The weights are
  declared once at module level and reused by the explanation.
- `app/[lang]/analyzer/page.tsx` — the surface, on Atlas tokens.
- The money surface's existing mortgage card states its input values beside its
  output.
- Sensitivity and projection are the same calculation over a declared grid — one
  function, not two.

**Definition of done**
- Every score is reproducible from its factors by hand: the components sum to the
  score, and the score is not adjusted after the fact.
- A factor that cannot be evaluated for a listing is **absent from the
  breakdown, and the UI shows a dash — never a zero** (the rule above). A missing
  vacancy assumption is not a 0 % vacancy.
- Sensitivity states the grid it swept, so a result cannot be mistaken for a
  full-range proof.

**Check:** analyse a listing. Each factor names its input. Blank one input — the
row shows a dash and the score is recomputed from what remains, visibly.

---

## Checkpoint 18 — Voice search and natural-language filters

**State:** filters are a form. The concierge parses natural language but only for
its own retrieval (checkpoint 2), and the site has no input mode beyond typing.

**Source:** `Real-State-AI`'s README — GPT-4o-mini with a system prompt that maps
natural language onto **exact API parameters** (its worked example: "Penthouses
for sale in Les Bons less than 400000 €" →
`location=33&transaction_type=1&property_type=15&maxprice=400000`), plus **Whisper
voice search**. Borrowed: the conversion task and the voice transport. Not
borrowed: GPT-4o-mini itself — checkpoint 2's parser is already the mapping, on
`ChatNVIDIA`.

**The delta:** voice is the new *input mode*, not a new parser. The transcript is
text, and checkpoint 2's `parse_query` is the only thing that may convert it.

**Files**
- `components/search/VoiceSearch.tsx` — the transport: microphone permission,
  recording state, transcript, and an explicit failure state for each.
- `app/api/transcribe/route.ts` — Whisper, server-side, key never in the browser.
- The listings search form accepts a transcript and calls the one parser.

**Definition of done**
- A denied microphone permission is a message the visitor reads. A failed
  transcription is an error, never an empty query that reads as "no results".
- The parser is still one function. Voice adds no second conversion path.
- `app/api/transcribe` has no `NEXT_PUBLIC_*` key and cannot be called from
  another origin to spend our quota.

**Check:** click the mic, speak "villas in Cedar Heights under 4M". The filters
populate as if typed. Deny the permission — a clear refusal.

---

## Checkpoint 19 — The three-dimensional listing surface

**State:** every listing is photographs.

**Source:** four repos, all three.js/WebGL viewers, and one that is the model for
the whole feature: `templates-bnb-website`. Its README describes a scroll-driven
tour — **scroll position becomes a position along the tour** (a value like `2.5`),
the **floor plan highlights the room in view**, the **house is clickable to jump
to a room**, a roof that lifts between stops, and an inline-SVG "Getting here" map
with per-route highlighting. It states plainly that it has **no backend and no
booking engine** — every "Book" button links to the property's own booking
system. That honesty is the part worth borrowing as much as the 3D.
`3d-property-f`, `Virtual-Home-Tour-3D-Web` and `3d-real-estate` are WASD
walkthroughs and confirm the demand, adding nothing beyond it.

**The delta:** a listing the buyer can move through. The scroll coupling is the
part that makes it a tour rather than a viewer: the position along the tour is
derived from scroll, and the floor plan is derived from the same value, so there
is one source of truth for "where am I".

**Files**
- `components/listing/Tour.tsx` — the viewer, one scroll-derived position, the
  floor-plan sync, and clickable rooms.
- The listing page renders it for listings that have a model, and renders the
  ordinary gallery for those that do not — **an honest absence, not a blank
  frame**.
- No package is added beyond what the repo already has for the existing 3D work.

**Definition of done**
- One number drives the tour and the floor plan. No second scroll listener
  computing its own idea of position.
- No model, no broken canvas: the page falls back to the gallery and says nothing
  about 3D.
- Every tour keyboard-navigable; scroll is an input, not the only input.

**Check:** open a listing with a model. Scroll; the floor plan follows. Click a
room; the tour jumps. Open one without; the gallery renders.

---

## Checkpoint 20 — Map and graph: snapshot stats, similar homes, and why

**State:** there is a map page. It has no results panel, no snapshot statistics,
no "why was this recommended", and no live chart inside the chat.

**Source:** `EstateWise-Chapel-Hill-Chatbot`'s README, which specifies these as
four separable products: `/map` (accepting `?zpids=` or a `?q=` **capped at 200
for performance**, with a right-side Results Panel of Snapshot stats — median
price, average $/sqft, average beds/baths, home-type mix — and Top Matches cards
that focus the matching marker), chat replies that auto-include a **"View on Map"
link when a Zillow property link is present**, a Visualizations page with **live
Chart.js graphs in-chat**, and `/insights` with Explain Relationship (shortest
graph path shown as a mini node-edge diagram), Graph Similar Properties, and a
Global Graph View. Plus `Villow`'s Google-Maps-marker index browse. The graph
traversal produces the exact sentence checkpoint 3 needs: "recommended because
it's in the same neighborhood and similar in price/size to a liked home".

**The delta:** the map is currently a place listings appear. This makes it a
surface that answers questions — and the 200 cap is a rule, not a detail: the
README states it as a performance bound, and a plan that drops the bound drops the
reason the surface works.

**Files**
- `components/map/ResultsPanel.tsx` — snapshot stats and top matches, focus a
  marker.
- The concierge's cards event gains an optional `mapQuery` link, present only
  when the answer's cards can be mapped — no link when they cannot.
- `components/insights/` — relationship explanation and similar properties.
- The cap is one constant, declared once, applied to the `?q=` path only.

**Definition of done**
- The 200 cap is enforced server-side and the panel says when it truncated — a
  truncated result set is reported, not silently shown as complete.
- A "View on Map" link exists exactly when the cards have mappable ids.
- The relationship explanation names the path it found, and a path that does not
  exist says so rather than rendering an empty diagram.

**Check:** search from the map. The panel shows stats. Ask the concierge for
listings; the reply offers the map link. Open `/insights` — the same listings,
related by stated reasons.

---

## Checkpoint 21 — Two proofs, not one: the transport and the model

**State:** `tests/test_config.py` is 185 lines and 47 assertions about config,
validation and the NDJSON contract. That is a real suite, and it is silent on the
one thing the brief actually asked for: whether `stepfun-ai/step-5-preview`
answers.

**Source:** `ai-real-estate-assistant`'s test suite, which separates what it can
prove offline from what it cannot. That separation is the discipline.

**The delta:** a green suite is currently the only evidence anyone has, and it
proves the wrong thing — a misconfigured endpoint fails at startup
(`ConfigError`), so a suite that passes says the process boots, not that the
model thinks. Two suites, declared apart, each refusing to fake the other:

- **`tests/` — offline, always run, always green.** Config, validation, the
  NDJSON contract, retrieval, scoring, the stage machine. No network. A mock
  model lives here, and it is labelled a mock.
- **`tests/live/` — opt-in, marked `@pytest.mark.live`, skipped unless
  `RUN_LIVE_TESTS=1`.** One greeting, one tool call, one streamed answer. It
  asserts only on what the endpoint reports about itself, never on the content
  of the answer — a sentence-shaped assertion on a live model is a test that
  fails on a Tuesday for no visible reason.

The mock in `tests/` **cannot pass by construction** the live assertions, and
the live tests never stand in for the offline ones. There is no `try: live
except: offline` anywhere: a live failure is a failure with a name, and the
result is reported as "the model did not answer", not "the suite passed".

**Files**
- `tests/live/test_endpoint.py` — one streaming call, asserting on the event
  sequence and the stop reason.
- `pyproject.toml` — the `live` marker registered, and `addopts` left alone so
  the default run stays offline.
- `.env.example` — `RUN_LIVE_TESTS=0` documented beside the key it gates.
- `README.md` — which suite proves what, and how to run each.

**Definition of done**
- `pytest` passes with no network and no `NVIDIA_API_KEY` in the environment.
- `pytest -m live` with `RUN_LIVE_TESTS=1` either passes or fails naming the
  endpoint's own status. Neither outcome is ever reported as "tests skipped".
- The word "mock" appears in the name of every fake model in `tests/`.

**Check:** with no key set, `pytest` — green. With a key and
`RUN_LIVE_TESTS=1`, `pytest -m live` — either green or a named failure. Nothing
in between.

---

## Checkpoint 22 — Reconcile the plan against what the work exposed

**State:** the plan above is written before the code. Some of it will be wrong in
the way checkpoint 6 was written wrong: from a document rather than from the
file. Four claims in it are already the ones I would bet were wrong, and the
checkpoint is where they get corrected rather than argued.

**Source:** no repo. This is the checkpoint that stops the earlier mistake from
repeating.

**The delta:** the earlier plan was built from the inherited feature matrix, and
checkpoint 6's State line said "five stub files with no data source" about a
component that fetches four collections in parallel with loading, error and
retry states. That sentence is now corrected in place, because a plan whose
facts are wrong is worse than no plan — it hides the real work under work
already done.

The four claims to re-verify against the working tree at this checkpoint:

1. **Checkpoint 6's admin fetch is read-only in practice.** `AdminView.tsx`
   loads properties, neighborhoods, agents and developments through one
   `useAsync`, then holds an in-memory edits layer "no effects, no persistence".
   The claim to check is that checkpoint 6 does not re-describe the loading it
   already does — the delta is the write path, not a rewrite of the read.
2. **`app/api/inquiries/route.ts` validates what it claims to.** It casts
   `body as never` twice, which disables TypeScript's checking on exactly the
   value the route is responsible for, so fields `validateInquiry` never examined
   reach `submitInquiry`. The claim to check is that checkpoint 5 removes the
   casts rather than adding validation around them.
3. **`lib/store.ts` reports a saved search that was not saved.** `set()` wraps
   `localStorage.setItem` in an empty `catch`, so a quota-exceeded write looks
   identical to a written one. Checkpoint 2's saved searches are the first thing
   built on this. The claim to check is that the store surfaces the failure
   rather than the surface that consumed it.
4. **The assistant-ui element catalogue is barely adopted.** Of roughly 140
   element files, `thread-list` has one reference and at least eleven have none.
   The claim to check is that the wiring checkpoints say what they actually wire,
   and that no checkpoint implies an element is in use because it exists.

**Files**
- This document. Each of the four is either confirmed with the line that proves
  it, or corrected with the same specificity.
- No production file changes in this checkpoint. It is a re-read, not a rewrite.

**Definition of done**
- Every State line in checkpoints 1–21 has been read against the file it names,
  at the revision where the work happened.
- Any line that turned out false is corrected in place, with the evidence, and
  the correction is visible in the diff rather than buried.
- Nothing is deferred to "a later pass" in this document.

**Check:** the diff for this checkpoint touches only `docs/`, and each changed
line names the file and line that made the change necessary.

---

## Sequence rationale

| # | Why here |
|---|---|
| 13 | **Moved to the front.** Checkpoint 6's `ADMIN_TOKEN` and checkpoint 12's redirect both assume an identity that does not exist until 13 lands. No visitor surface can be built on a simulation. |
| 14 | After 13, because a passkey is a credential on an account that must exist first. |
| 1 | Makes everything already built visible. Without it the AI is dead code. |
| 2 | The parser the concierge and saved searches must share; both surfaces break if it forks. |
| 3 | Explanation is cheap once ranking lands, and the concierge needs it before volumes do. |
| 4 | Memory before volume, because memory changes retrieval behaviour. |
| 5 | Highest value per hour, no schema — and it produces the data checkpoint 6 consumes. |
| 6 | Needs 5's leads and 13's identity. It is the "dashboard" the 5-hour brief names. |
| 7 | Pure, independent, deferred because nothing depends on it. |
| 8 | Uses 1's grounding; ships after the concierge is real so there is a surface to cite. |
| 9 | Uses 7's comps for like-for-like comparison. |
| 10 | Uses 3's explanation components and 4's memory. |
| 11 | **Correctness, not feature.** It is here because it needs the audit record, not because it is unimportant. |
| 12 | After 13, not last: its redirect needs the session this checkpoint protects. |
| 15 | The whole "5 hours, all components" brief is a console, and this is the console's behaviour. It rides on 13's identity. |
| 16 | Sits directly on top of 5's leads and 13's identity — the acquire pipeline *is* the lead table, with stages. |
| 17 | Uses 3's explanation and 7's underwriting on a real money surface. |
| 18 | Voice and filter conversion both feed checkpoint 2's one parser; shipping them well needs it. |
| 19 | The three-dimensional listing surface, deliberately last among features — Atlas is already the strongest visually and this is the one checkpoint that risks that. |
| 20 | Maps and graphs need data every other checkpoint produced. |
| 21 | Independent, pure, and the closest thing to a safety net — so it is near last, not first. |
| 22 | Changes only what is *not* done, and only if the work above exposes something the plan missed. |

### Checkpoint placement map

```
13 auth ──▶ 14 passkeys
     │
     ├──▶ 6 admin (needs identity)
     └──▶ 12 route group (needs the session)
13 ──▶ 15 operator console ──▶ 16 acquire pipeline ──▶ 17 deal analyzer
2 ──▶ 18 voice + filter conversion        (parser first, voices second)
everything ──▶ 19 3D walkthrough          (highest visual risk, last feature)
everything ──▶ 20 map + graph             (consumes the data)
everything ──▶ 21 transport-vs-model tests
```

## Remaining borrows, assigned rather than dropped

Every one of these was found in the README pass and belongs to a checkpoint that
already exists. They are listed here so the audit trail shows they were not
missed a second time; the checkpoint named owns the work.

| Borrow | Source | Lands in |
|---|---|---|
| Thread history: auto-titled conversations, full-text search over past threads, edit a sent message and branch, thumbs-up/down feeding ranking weights | `EstateWise-Chapel-Hill-Chatbot` | 3 (branches), 4 (weights), 20 (search) |
| Expert switching between named assistants | `EstateWise-Chapel-Hill-Chatbot` | 2 |
| Nine-tool belt (comparables, payment, crime, demographics, climate, flood, walkability, transit, mortgage) + CMA wizard + city analytics | `ai-real-estate-assistant` | 7, 17 |
| Document upload the concierge can read | `ai-real-estate-assistant` | 8 |
| Agent directory with direct contact | `ai-real-estate-assistant` | 6 |
| Access-token rotation with an httpOnly refresh cookie; Google sign-in behind the same cookie | `ai-real-estate-assistant`, `Real-Estate-Website` | 13 |
| Per-listing JSON-LD | `EstateWise-Chapel-Hill-Chatbot` | 1 |
| A capabilities endpoint that reports what this build actually supports | `Real-Estate`'s honest "Not yet built" list | 21 |
| Neighbourhood index shown as a dash when unmeasured, never zero | `ai-real-estate-assistant` | 3 |
| Review queue, viewing bookings, versioned admin edits | `BuildEstate` | 6, 16 |
| Type-safe query selections; transactional lease activation that cannot double-issue | `rentnest-api` | 7, 16 |
| Admin CRUD and file uploads (Multer) | `Hozn` | 6 |
| PWA install prompt, gated on a real service worker | `Real-Estate` | 21 |

## What is deliberately not borrowed

- **The 17-provider abstraction** (`ai-real-estate-assistant`). Eleven of
  seventeen are one `base_url` string apart, and `ModelCapability` is declared
  and read nowhere — nothing stops an agent being routed at a model with no tool
  support. One `ChatNVIDIA` client with a declared capability assertion covers
  the real cases.
- **Twelve-agent orchestration** (`EstateWise`). Cost and maintenance dressed as
  capability.
- **`EstateWise`'s RRF pipeline.** Proven broken by executing the arithmetic, not
  by reading it: `agentic-ai/src/context/rag-pipeline.ts:122` computes
  `1/(k + rank + 1)` with `rrfK=60` (line 58), line 137 overwrites `score` with
  that fused value, and line 87 filters `score >= minScore` where the default is
  0.1 (line 31). The maximum fused score with the default config is **0.016393** —
  so a default-constructed pipeline returns nothing, always. I ran the arithmetic
  to confirm this session rather than asserting it.

  **Why the bug survived, which is the part worth copying as a warning:** there
  *is* a test — `agentic-ai/tests/context.test.mjs:47` constructs the pipeline as
  `new HybridRAGPipeline({ minScore: 0.001 }, …)`. The one test that exercises
  retrieval sets the threshold six orders of magnitude looser than the default,
  so it passes while the shipped configuration retrieves nothing. A test that
  overrides the very value the defect lives in proves nothing about the default.
  The *shape* is borrowed only if a hybrid retriever is ever needed; the code is
  not.
- **`ai-real-estate-assistant`'s auth.** `require_role` is dead code imported by
  nothing, and a demo-env anonymous caller gets the admin identity via a
  self-asserted `X-Session-ID`. The auth reference is
  `Real-Estate-Website/backend/middleware/authMiddleware.js` (pins `HS256`,
  session-version claim that revokes every token with one column bump).
- **AlphaEstate's auth bypass**, `Real-State-AI`'s identifier-injection defect,
  Villow's committed secret. Copy nothing from these three.
- **Any other repo's visuals.** Atlas's `globals.css` is frozen: no colour, font,
  radius, shadow or spacing value that is not already in it.
- **Streamlit** as a chat surface. It would impose its own theme and layout on
  the "don't change Atlas" constraint.

## Out of scope, with reasons

- A second database. The catalogue is one JSON file; the leads leave via webhook.
  Postgres is a later decision, not a checkpoint.
- A vector store. 29 listings do not need one; `CatalogueIndex` already answers
  "something like the villa on the bay" in-process.
- Payments. `rentnest-api`'s Stripe model is the only one in the corpus and this
  scope has no purchase flow.
- **Three of the four 3D repos.** `3d-property-f`, `Virtual-Home-Tour-3D-Web` and
  `3d-real-estate` are WASD walkthrough viewers: they prove the demand and add
  nothing beyond it. The fourth is different and **is** borrowed — see checkpoint
  19, which takes `templates-bnb-website`'s scroll-coupled tour with floor-plan
  sync, not a free-fly camera. (An earlier revision of this list excluded the 3D
  walkthrough outright; the README pass reversed that, so the exclusion above
  stands only for the three walkthrough repos.)
- A tour for every listing. A model is rendered where one exists and the ordinary
  gallery renders where one does not; the absence is stated, not stubbed.
- A second deployment for the AI. `ai/` runs beside `npm run dev`.