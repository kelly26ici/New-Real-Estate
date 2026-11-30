# Atlas — What the Platform Actually Does

**Status: in active development.** This document describes the platform we are
building and what is working today, so it can be read as a capability brief
rather than a sales page. Everything marked *shipped* is in the repository and
runs; everything marked *in development* is committed to the delivery plan and is
not yet available to a visitor.

**Who this is for:** decision-makers at a real estate agency evaluating what the
platform can do for the business — the AI assistant, the website, and the operator
tools behind them.

---

## 1. The product in one paragraph

Atlas is a bilingual (English and Arabic) real estate platform with a working
AI concierge. A visitor browses listings, asks questions in plain language, gets
answers grounded in a real catalogue with the sources named, and can save what
they care about. Behind it, agency staff get accounts, passkeys, and a dashboard.
The AI is a Python service using tool-backed retrieval and grounding rules that
refuse to invent a listing that does not exist — a fabricated answer fails loudly
instead of reading as a confident success.

---

## 2. What a visitor can do today

**Shipped**

| Capability | Detail |
| --- | --- |
| Browse sale and rent listings | 29 listings with purpose, price, beds, baths, area, neighbourhood, amenities |
| Full listing pages | Detail pages per listing with 3D hero scenes, image galleries, related listings |
| Map view | Leaflet-based map surface over the catalogue |
| Compare | Side-by-side comparison of listings |
| Saved listings and saved searches | Saved surfaces, with the storage gap called out below |
| Mortgage calculator | Financing arithmetic in the user's own language |
| Valuation and sell pages | Intake surfaces for owners considering a sale or a valuation |
| Neighbourhood and development guides | Neighbourhood and development index pages plus per-slug detail |
| Journal | Editorial pages, per-article detail |
| Agents directory | Agent profiles |
| Contact, FAQ, About, Privacy, Terms, Landlords | Standard public surfaces |
| Bilingual throughout | English and Arabic dictionaries for every surface; RTL supported |
| Dark mode | System-aware theming |
| SEO | `sitemap.ts`, `robots.ts`, structured data (JSON-LD), Open Graph images |
| Enquiry capture | Inquiry, viewing-request and valuation-request forms, validated server-side, forwarded to the backend in remote mode. **In demo mode nothing is delivered** — the UI labels the result `simulated` rather than pretending it was sent. |

**The concierge (shipped)**

| Capability | Detail |
| --- | --- |
| Streaming answers | Token-by-token streaming from the Python agent over NDJSON |
| Grounding | Answers are checked against the catalogue; a listing that is not there returns an error, not an invented card |
| Property retrieval tool | The agent calls a tool with validated filters rather than free-text guessing |
| Bilingual context | The visitor's language is carried into every turn |

---

## 3. What the business side can do

**Shipped**

| Capability | Detail |
| --- | --- |
| Real accounts | Registration and sign-in with hashed passwords, backed by a signed-token session |
| Sessions | Access and refresh tokens; sign-out revokes the refresh token server-side |
| Passkey registration | Signature over WebAuthn options with `require_user_verification`; resident keys so the authenticator can name the account |
| Passkey sign-in | Sign in with a passkey alone, no email typed; the ceremony challenge is single-use and bound to the account that started it |
| Credential management | Add and remove passkeys per account; removing one does not affect the others |
| Admin console | Operator console over the catalogue: properties, categories, locations, agents, developments, images, featured, and request lists |

**In development**

| Capability | Where it sits in the plan |
| --- | --- |
| Saved searches that the concierge can retrieve by, and that sync across devices | Checkpoint 2 |
| Ranking explanations on concierge cards | Checkpoint 3 |
| Buyer memory across turns | Checkpoint 4 |
| Leads with a real destination on the backend | Checkpoint 5 |
| Dashboard reading real lead data | Checkpoint 6 |
| Underwriting on a money surface | Checkpoint 7 |
| Citations: every concierge answer names its evidence | Checkpoint 8 |
| Price history and anomaly surfacing | Checkpoint 9 |
| Behavioural personalisation | Checkpoint 10 |
| Source-verification assertions for the verification badge | Checkpoint 11 |
| Acquisitions console, acquire pipeline, Deal Analyzer | Checkpoints 15–17 |
| Voice search and natural-language filter conversion | Checkpoint 18 |
| Three-dimensional listing surface | Checkpoint 19 |
| Map and graph analytics | Checkpoint 20 |

---

## 4. How the AI works, in plain terms

The agent is not a prompt bolted onto a search box. It is a small Python service
(`ai/`, 1,883 lines across 16 modules) that:

- **Calls a tool, then answers.** Property retrieval is a declared tool with
  validated parameters — `purpose` in `{sale, rent}`, positive integers for beds
  and area — so the model cannot narrow a search with a value the system does not
  accept.
- **Enforces grounding in middleware.** A middleware sits between the model and
  the answer and raises when the answer names something outside the catalogue.
  The failure is surfaced as an error event in the stream, so a failed answer can
  never be mistaken for a successful one that found nothing.
- **Runs on a declared model.** `stepfun-ai/step-5-preview` through
  `ChatNVIDIA`, configured in one place with `SecretStr` keys read from a
  gitignored environment file.
- **Is tested.** 113 automated tests cover the auth surface, the ceremonies, the
  retrieval filters and the grounding rules. The signature, attestation and
  COSE-key checks are the library's, exercised in a browser against a real
  authenticator rather than mocked in a unit test.

---

## 5. What is deliberately not claimed

Being straight about limits is part of how this is built:

- **This platform does not replace a valuer, a lawyer or an agent.** It answers
  from a catalogue it holds and shows its sources. Judgement stays with people.
- **The catalogue is a demo dataset.** 29 listings in `data/properties.json`.
  Wiring the platform to a live listing feed is a data task, not an AI task.
- **Inference against the live model endpoint is not yet verified.** Unit tests
  cover the agent's logic; the end-to-end answer path is confirmed in the
  browser, which is where it is ultimately judged anyway.
- **Saved searches survive in the browser, not yet on the server.** A failure to
  persist would currently read as a success, and that is a known defect being
  closed rather than something this document papers over.

---

## 6. Where the AI is going

The plan behind this document (`docs/plans/BORROW-PLAN.md`) sequences the work
in 22 checkpoints, each one a change visible in the running app. The direction
of travel, in the order it matters to the business:

1. **The concierge gets real retrieval and memory** — remembered preferences, and
   why each listing ranked where it did.
2. **The operator console becomes a workspace** — leads with stages, comparable
   sales, versioned underwriting, and a deal scorecard.
3. **Natural language reaches every filter** — voice and typed input both convert
   to the same validated query, with one parser shared by the concierge and the
   listings page.
4. **Correctness is treated as a feature, not a nicety** — source-verification
   assertions for the verification badge, and price anomaly surfacing.

---

*Source of truth for delivery status is the repository and
`docs/plans/BORROW-PLAN.md`; this file is a summary written for a non-technical
reader and it is updated when the picture changes.*