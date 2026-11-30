# Borrow Plan — Every Other Repo's Features Into New-Real-Estate

> Goal: take the features the other 23 repos have that New-Real-Estate does not,
> and land them one checkpoint at a time, each visible in the running app.
>
> Checkpoint = a commit you can open in the browser and see. Done means seen.
> Each checkpoint names the file it proves in `New-Real-Estate`, and the check
> at the bottom is what you run to see it.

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

**State:** `components/admin/` is five files — `AdminView`, `AdminProperties`,
`AdminSections`, `AdminUi`, `Tabs` — all with no data source.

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
- The admin components switch from stub data to `remoteGet` against those.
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

## Sequence rationale

| # | Why here |
|---|---|
| 1 | Makes everything already built visible. Without it the AI is dead code. |
| 2 | The parser the concierge and saved searches must share; both surfaces break if it forks. |
| 3 | Explanation is cheap once ranking lands, and the concierge needs it before volumes do. |
| 4 | Memory before volume, because memory changes retrieval behaviour. |
| 5 | Highest value per hour, no schema — and it produces the data checkpoint 6 consumes. |
| 6 | Needs 5's leads. It is the "dashboard" the 5-hour brief names. |
| 7 | Pure, independent, deferred because nothing depends on it. |
| 8 | Uses 1's grounding; ships after the concierge is real so there is a surface to cite. |
| 9 | Uses 7's comps for like-for-like comparison. |
| 10 | Uses 3's explanation components and 4's memory. |
| 11 | **Correctness, not feature.** It is here because it needs the audit record, not because it is unimportant. |
| 12 | Last, because it is the only one that can break appearance. |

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
- The 3D walkthrough from `Virtual-Home-Tour-3D-Web`. Atlas is already the
  strongest visually; it does not need help looking good.
- A second deployment for the AI. `ai/` runs beside `npm run dev`.