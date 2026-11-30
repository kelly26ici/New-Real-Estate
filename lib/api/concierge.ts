/**
 * AI concierge — the question-answering surface over the catalogue.
 *
 * Two paths behind one function, the same shape as every other module in
 * `lib/api/`: `answerConcierge` branches on the environment and otherwise
 * answers locally. The local path is the shipping configuration — with no
 * `CONCIERGE_PROVIDER_URL` set, every answer a visitor reads comes from
 * `answerLocally` — which is why this module is written and tested first, and
 * why `answerLocally` is the only path with a unit test
 * (`eslint-rules/concierge.test.mjs`). The provider path is env-gated and
 * tested by hand against a real key; a unit test of it would be a test of a
 * mock.
 *
 * Three constraints shape this file:
 *
 * 1. **The provider call is not routed through `remotePost`.** `remotePost`
 *    hard-codes `Authorization: Bearer ${apiConfig.backendKey}` against our own
 *    backend (OBSERVED `lib/api/remote.ts`). The concierge's provider is a
 *    third party, and `BACKEND_API_KEY` authenticates Atlas-to-our-backend —
 *    forwarding it would hand one host's credential to another. So this module
 *    reads its own server-only env vars and calls the provider directly.
 *
 * 2. **The provider URL is a fixed env var, never derived from the request.**
 *    There is no code path where a user-supplied hostname becomes the fetch
 *    target.
 *
 * 3. **The demo-mode contract Atlas already honours.** A simulated answer says
 *    so — the same convention as `submitInquiry` returning
 *    `{ ok: true, simulated: true, reference: "DEMO-INQ-…" }`. `answerLocally`
 *    can only ever return `simulated: true`, and it says the words out loud
 *    rather than leaving the flag for the UI to interpret.
 */
import { getDictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/config";
import { listNeighborhoods } from "./locations";
import { listProperties } from "./properties";
import type { Neighborhood, Property, PropertyQuery } from "./types";

/** Evidence projection — the 12 fields the answerer reads and the card renders.
 * One object serves both, so there is no second serialisation to drift. */
export interface ConciergeCard {
  ref: string;
  slug: string;
  /** The listing's store key. The compare tray and every card's compare button
   * address a listing by `p.id`, so the concierge card carries it or its
   * compare control cannot reach the same store. `ref` is the human label;
   * this is the identifier. */
  id: string;
  /** Localised so the renderer does not re-pick a language. */
  title: string;
  location: string;
  price: number;
  currency: string;
  purpose: "sale" | "rent";
  type: string;
  style: string;
  bedrooms: number;
  bathrooms: number;
  area: number;
  neighborhood: string;
}

export interface ConciergeTurn {
  role: "user" | "assistant";
  text: string;
}

export interface ConciergeInput {
  /** The current turn's text. */
  message: string;
  lang: Locale;
  /** Prior turns, newest last. Capped by the route's validator; this module
   * answers the current message and does not depend on the history. */
  history?: ConciergeTurn[];
  /** What the visitor is looking at: route, active filters, saved and compared
   * listings. Registered by `useAssistantContext` and read by the adapter at
   * send time, so it describes the page at the moment the question was asked.
   *
   * The local answerer ignores it — it answers from the turn's own words, and
   * inventing a second interpretation of the page would let the two disagree.
   * The provider path forwards it, because a model cannot see the URL. Capped
   * by the validator for the same reason the turn is: an unbounded string
   * reaching a provider is a cost nobody consented to. */
  context?: string;
}

export interface ConciergeAnswer {
  /** The sentence(s) the visitor reads. */
  text: string;
  /** Up to 4 listings the answer is grounded in, in relevance order. */
  cards: ConciergeCard[];
  /** The query the turn mapped to, so the UI can show what was understood. */
  query: PropertyQuery;
  /** True on the local path, always. Mirrors `submitInquiry`'s demo flag. */
  simulated: boolean;
  /** True when the catalogue had nothing to match, so the drawer renders the
   * widen-your-search state instead of an empty answer. */
  noMatch: boolean;
}

/**
 * Whether the provider path is configured.
 *
 * All three variables are required, because a provider that rejects the request
 * for a missing one fails every answer: gating on two and discovering the third
 * inside `answerFromProvider` would route a URL-and-key-only configuration into
 * calls that can only fail, which reads as an outage rather than as a
 * misconfiguration.
 */
export function isConciergeRemote(): boolean {
  return Boolean(
    process.env.CONCIERGE_PROVIDER_URL &&
      process.env.CONCIERGE_API_KEY &&
      process.env.CONCIERGE_MODEL,
  );
}

/** Cap on a single turn and on each remembered one. A visitor's prose does not
 * need more than this, and an unbounded string reaching a provider is a cost
 * nobody consented to. */
const MAX_TURN = 2_000;

/** Remembered turns sent with each request, bounding the prompt size. The
 * answerer reads only the current turn; history exists for the provider alone.
 *
 * Exported so the drawer keeps to the same cap: a client that kept more turns
 * locally than this would send bodies the route rejects. */
export const MAX_HISTORY = 6;

/** Cap on the page-context string. It is a short human summary — the route, the
 * active filters, the saved and compared listings — so a few thousand
 * characters is already far more than the content can carry, and an unbounded
 * string reaching a provider is a cost nobody consented to. */
export const MAX_CONTEXT = 4_000;

/** Cards returned per answer, on both paths. Exported so the drawer's hint
 * states the same number the answerer actually returns. */
export const MAX_CARDS = 4;

/**
 * Whether a request body is a concierge turn, server-side.
 *
 * Deliberately not in `lib/api/validation.ts`: that file is shared between the
 * browser and the server and returns translatable message keys. A cap on input
 * length is the server's to enforce — the client must not be the only thing
 * keeping a request small — and the caller only needs a yes or no, so there is
 * no message to translate.
 */
export function validateConcierge(body: unknown): body is ConciergeInput {
  if (typeof body !== "object" || body === null) return false;
  const b = body as Record<string, unknown>;
  if (typeof b.message !== "string" || !b.message.trim() || b.message.length > MAX_TURN) return false;
  if (b.lang !== "en" && b.lang !== "ar") return false;
  if (b.context !== undefined && (typeof b.context !== "string" || b.context.length > MAX_CONTEXT)) return false;
  if (b.history === undefined) return true;
  if (!Array.isArray(b.history) || b.history.length > MAX_HISTORY) return false;
  // Every entry checked, on every path. An absent optional field must never
  // short-circuit an independent one's checks: `context` being missing has
  // nothing to do with whether history is well formed, and a guard that skips
  // is worse than one that is missing.
  return b.history.every((h) => {
    if (typeof h !== "object" || h === null) return false;
    const t = h as Record<string, unknown>;
    const role = t.role;
    return (role === "user" || role === "assistant") && typeof t.text === "string" && t.text.length <= MAX_TURN;
  });
}

/** One line of the NDJSON wire, written to the stream by the route. */
export type ConciergeEvent =
  | { kind: "delta"; text: string }
  | { kind: "cards"; items: ConciergeCard[] }
  /** The filters the turn mapped to, serialised with `serializeQuery`, for the
   * visitor to apply to the listings page. A line of its own rather than a
   * field on `end`, because `end` is the terminator and the adapter relies on
   * it carrying nothing else when it decides the stream was complete. */
  | { kind: "filters"; query: string }
  | { kind: "end"; stop: "done" | "error"; answerId: string };

/** Project a listing to the evidence shape both the prompt and the card read. */
function toCard(p: Property, lang: Locale): ConciergeCard {
  return {
    ref: p.ref,
    slug: p.slug,
    id: p.id,
    title: p.title[lang],
    location: p.location[lang],
    price: p.price,
    currency: p.currency,
    purpose: p.purpose,
    type: p.type,
    style: p.style,
    bedrooms: p.bedrooms,
    bathrooms: p.bathrooms,
    area: p.area,
    neighborhood: p.neighborhood,
  };
}

/**
 * Map a turn's text onto the catalogue's existing filter vocabulary.
 *
 * Deliberately NOT `parseQuery`: that reads `URLSearchParams`, where every
 * value is already a canonical token. A visitor types prose, so this matcher
 * looks for the vocabulary *inside* the prose — the amenity and type words, the
 * purpose literals, and the numbers that introduce a price, a bedroom count or
 * an area. Deterministic and free, which is the point: no model is consulted to
 * build a filter, so there is no injection surface and no cost.
 *
 * Only words the catalogue's vocabulary holds become filter values. There is
 * deliberately no leftover free-text clause: `filterProperties` requires every
 * term of `q` to appear in the row (`textScore` returns 0 on the first miss),
 * so any word a visitor types that no row carries — an adjective, an article, a
 * noun the catalogue has no name for — would silently discard the filters that
 * did work. A turn that matches no vocabulary therefore yields an empty query,
 * which the caller reads as "show me the catalogue" rather than "no match".
 *
 * The tables are bilingual because the dictionary is. Every Arabic key is the
 * existing `ar` label for the canonical value it maps to, so a visitor typing
 * what the site shows them gets the filter that label means; one source of
 * truth per fact means the two can't drift.
 */
const AMENITY_WORDS: Record<string, string> = {
  pool: "pool", swimming: "pool", مسبح: "pool",
  garden: "garden", yard: "garden", حديقة: "garden",
  gym: "gym", fitness: "gym", "نادٍ رياضي": "gym",
  parking: "parking", garage: "parking", "موقف سيارات": "parking",
  security: "security", حراسة: "security",
  balcony: "balcony", شرفة: "balcony",
  terrace: "terrace", تراس: "terrace",
  "smart home": "smart-home", "منزل ذكي": "smart-home",
  "sea view": "sea-view", seaside: "sea-view", waterfront: "sea-view", "إطلالة بحرية": "sea-view",
  "city view": "city-view", skyline: "city-view", "إطلالة على المدينة": "city-view",
  elevator: "elevator", lift: "elevator", مصعد: "elevator",
  spa: "spa", sauna: "spa", سبا: "spa",
  concierge: "concierge", "خدمة استقبال": "concierge",
  rooftop: "rooftop", سطح: "rooftop",
  fireplace: "fireplace", مدفأة: "fireplace",
};

const TYPE_WORDS: Record<string, string> = {
  villa: "villa", villas: "villa", فيلا: "villa", فلل: "villa",
  apartment: "apartment", apartments: "apartment", شقة: "apartment", شقق: "apartment",
  penthouse: "penthouse", penthouses: "penthouse", بنتهاوس: "penthouse",
  townhouse: "townhouse", townhouses: "townhouse", "تاون هاوس": "townhouse",
  residence: "residence", مسكن: "residence", مساكن: "residence",
  house: "house", "family house": "house", منزل: "house", "منزل عائلي": "house", منازل: "house",
  home: "house",
  land: "land", plot: "land", lot: "land", أرض: "land", "قطعة أرض": "land",
};

const STYLE_WORDS: Record<string, string> = {
  contemporary: "contemporary", معاصر: "contemporary",
  modernist: "modernist", modern: "modernist", حديثي: "modernist",
  mediterranean: "mediterranean", متوسطي: "mediterranean",
  minimalist: "minimalist", minimal: "minimalist", مينيمال: "minimalist",
  traditional: "traditional", classic: "traditional", تقليدي: "traditional",
};

const PURPOSE_WORDS: Record<string, "sale" | "rent"> = {
  buy: "sale", buying: "sale", purchase: "sale", own: "sale", sale: "sale",
  "for sale": "sale", sell: "sale", شراء: "sale",
  "للبيع": "sale",
  rent: "rent", rental: "rent", renting: "rent", lease: "rent", let: "rent",
  "for rent": "rent", إيجار: "rent",
  "للإيجار": "rent",
};

const FURNISHED_WORDS: Record<string, string> = {
  furnished: "furnished", unfurnished: "unfurnished", "semi-furnished": "semi",
  مفروش: "furnished", "غير مفروش": "unfurnished", "مفروش جزئياً": "semi",
};

const COMPLETION_WORDS: Record<string, string> = {
  ready: "ready", "off-plan": "off-plan", "off plan": "off-plan",
  "under construction": "under-construction",
  جاهز: "ready", "على الخارطة": "off-plan", "قيد الإنشاء": "under-construction",
  "قيد الانشاء": "under-construction",
};
  /** Both scripts' number words. `\b` cannot anchor Arabic, so the Arabic forms
 * are matched bare and the word map is keyed by whatever text was captured. */
const ENGLISH_WORDS = "one|two|three|four|five|six|seven|eight";
const ARABIC_WORDS = "واحد|اثنان|اثنين|ثلاث|ثلاثة|أربع|أربعة|خمس|خمسة|ست|ستة|سبع|سبعة|ثمان|ثمانية";

const WORD_NUM: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  "واحد": 1, "اثنان": 2, "اثنين": 2, "ثلاث": 3, "ثلاثة": 3,
  "أربع": 4, "أربعة": 4, "خمس": 5, "خمسة": 5, "ست": 6, "ستة": 6,
  "سبع": 7, "سبعة": 7, "ثمان": 8, "ثمانية": 8,
};

/** "three bedrooms" and "ثلاث غرف" both mean 3.
 *
 * An Arabic noun phrase carries its complement as a trailing genitive — "غرف
 * نوم" is literally "rooms of-sleep" — so the bedroom matcher has to absorb
 * "نوم" and the definite-article form "النوم", not just "غرف". Leaving either
 * behind puts a word no catalogue row holds into the free text, and
 * `filterProperties`'s every-term match then discards listings that the parsed
 * filters alone would have returned. That is the Arabic failure mode in one
 * sentence: the English phrase "three bedrooms" is consumed as a single span,
 * so nothing survives to break it, while the Arabic one is not.
 *
 * The Arabic alternation is bare (`غرف`, never `\bغرف\b`): JS `\b` is
 * ASCII-only, so wrapping Arabic in it stops the match instead of anchoring it. */
const BED_TAIL = "غرف(?: النوم| نوم)?";
const BED_WORDS = new RegExp(`(?:\\b(\\d+)|(${ENGLISH_WORDS})\\b|(${ARABIC_WORDS}))\\s*(?:bed(?:room)?s?|br\\b|${BED_TAIL})`);
const BATH_WORDS = new RegExp(`(?:\\b(\\d+)|(${ENGLISH_WORDS})\\b|(${ARABIC_WORDS}))\\s*(?:bath(?:room)?s?|ba\\b|حمام)`);

/** Map a matched clause to its number, whichever script supplied it. */
const countOf = (m: RegExpMatchArray) => (m[1] ? Number(m[1]) : WORD_NUM[m[2] ?? m[3]]);

/** "200 m2" / "200 متر" both mean 200. */
const AREA_WORDS = /(\d[\d,]*)\s*(?:m²|m2|sqm|square metres?|square meters?|متر)/;

/** Price bounds. The number is either digits ("under 900k") or a bare article
 * plus a scale word ("under a million"), so the digit part is optional and the
 * scale word is the unit — with the article absorbed so no `illion` fragment
 * survives into the free text.
 *
 * Scale words are ordered longest-first within their alternation: `(?:k|million)`
 * lets the single-letter `m` win over `million` and leaves an `illion` term that
 * matches nothing. Arabic scales join as a separate alternation, not a second
 * branch of this one, because they are the same units under other names. */
const SCALES = "(?:million|thousand|k|m|مليون|آلاف|ألف)";
const UNDER_WORDS = new RegExp(`(?:under|below|less than|up to|max(?:imum)?|≤|تحت)\\s*(?:a\\s*)?\\$?\\s*(?:([\\d,]+(?:\\.\\d+)?)\\s*)?(${SCALES})?`);
const OVER_WORDS = new RegExp(`(?:over|above|more than|at least|from|min(?:imum)?|≥|فوق)\\s*(?:a\\s*)?\\$?\\s*(?:([\\d,]+(?:\\.\\d+)?)\\s*)?(${SCALES})?`);

/** Scale a written number the way a reader would: "a million" → 1_000_000.
 * Arabic scale words are their own names for the same units, not extra units. */
function scale(n: number, unit?: string): number {
  if (!unit) return n;
  const u = unit.toLowerCase();
  if (u === "k" || u === "thousand" || u === "ألف" || u === "آلاف") return n * 1_000;
  if (u === "m" || u === "million" || u === "مليون") return n * 1_000_000;
  return n;
}

function parseNumber(raw: string, unit?: string): number {
  return scale(Number(raw.replace(/,/g, "")), unit);
}

/** Split on whitespace and try every phrase length, so "sea view" and
 * "smart home" match as phrases while "sea" alone still finds the word. */
function matchPhrases(text: string, table: Record<string, string>, out: Set<string>) {
  const words = text.split(/\s+/);
  for (let len = 2; len >= 1; len--) {
    for (let i = 0; i + len <= words.length; i++) {
      const phrase = words.slice(i, i + len).join(" ");
      const hit = table[phrase];
      if (hit) out.add(hit);
    }
  }
}

/** Neighbourhood names as a phrase table, read from the data-access layer.
 *
 * The site's own copy promises this match — the composer placeholder says "Ask
 * about a neighborhood" and the no-match body says "ask about a neighborhood by
 * name" — so "in the old quarter" has to reach the `neighborhood` filter
 * `parseQuery` already exposes, not the free-text `q`. Addresses the one clause
 * that had no canonical field: every other table here maps to a filter column.
 *
 * Sourced from `listNeighborhoods`, never from `data/demo/*` directly, so the
 * remote path builds the same table from the backend's names. Bilingual keys are
 * normalised with the same `norm` `lib/search.ts` uses, so the Arabic name
 * matches a visitor typing what the site showed them. */
function hoodTable(hoods: Neighborhood[]): Record<string, string> {
  return Object.fromEntries(
    hoods.flatMap((h) => [
      [norm(h.name.en.toLowerCase()), h.slug],
      [norm(h.name.ar), h.slug],
    ]),
  );
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[ً-ٟ]/g, "");

/** The slug of the neighbourhood a turn names, or undefined when it names none. */
function matchHood(t: string, table: Record<string, string>): string | undefined {
  const words = t.split(/\s+/);
  for (let len = 3; len >= 1; len--) {
    for (let i = 0; i + len <= words.length; i++) {
      const hit = table[words.slice(i, i + len).join(" ")];
      if (hit) return hit;
    }
  }
  return undefined;
}

/**
 * Build a `PropertyQuery` from prose. Every clause is optional; a turn with no
 * recognisable vocabulary yields an empty query, which the caller treats as
 * "show me the catalogue" rather than "no match".
 */
export async function conciergeQuery(text: string): Promise<PropertyQuery> {
  const t = text.toLowerCase().trim();
  const q: PropertyQuery = {};
  const hoods = await listNeighborhoods();
  const HOOD_WORDS = hoodTable(hoods);

  const purposes = new Set<string>();
  matchPhrases(t, PURPOSE_WORDS, purposes);
  const purpose = [...purposes][0] as "sale" | "rent" | undefined;
  if (purpose) q.purpose = purpose;

  const hood = matchHood(t, HOOD_WORDS);
  if (hood) q.neighborhood = hood;

  const types = new Set<string>();
  matchPhrases(t, TYPE_WORDS, types);
  if (types.size) q.types = [...types] as PropertyQuery["types"];

  const styles = new Set<string>();
  matchPhrases(t, STYLE_WORDS, styles);
  if (styles.size) q.styles = [...styles] as PropertyQuery["styles"];

  const amenities = new Set<string>();
  matchPhrases(t, AMENITY_WORDS, amenities);
  if (amenities.size) q.amenities = [...amenities] as PropertyQuery["amenities"];

  const furnished = new Set<string>();
  matchPhrases(t, FURNISHED_WORDS, furnished);
  const furn = [...furnished][0];
  if (furn) q.furnished = furn as PropertyQuery["furnished"];

  const completions = new Set<string>();
  matchPhrases(t, COMPLETION_WORDS, completions);
  const completion = [...completions][0];
  if (completion) q.completion = completion as PropertyQuery["completion"];

  const beds = t.match(BED_WORDS);
  if (beds) q.beds = countOf(beds);

  const baths = t.match(BATH_WORDS);
  if (baths) q.baths = countOf(baths);

  const area = t.match(AREA_WORDS);
  if (area) q.minArea = parseNumber(area[1]);

  const under = t.match(UNDER_WORDS);
  if (under) q.maxPrice = parseNumber(under[1] ?? "1", under[2]);

  const over = t.match(OVER_WORDS);
  if (over) q.minPrice = parseNumber(over[1] ?? "1", over[2]);

  return q;
}


/** The sentence an answer is built from. Templates over data that exists. */
function answerSentence(cards: ConciergeCard[], lang: Locale, total: number): string {
  const t = getDictionary(lang);
  const n = cards.length;
  const listingWord = t.common.listings.replace("{n}", String(total));
  if (n === 0) return "";
  if (n === 1) {
    const c = cards[0];
    return lang === "ar"
      ? `أقرب ما تطابقه في الكتالوج هو ${c.title} في ${c.location} — ${listingWord} في المجمل، ولكل قطعة عرضها التوضيحي.`
      : `The closest match in the catalogue is ${c.title} in ${c.location} — ${listingWord} in total, every one of them illustrative.`;
  }
  const names = cards.map((c) => c.title).join(lang === "ar" ? "، " : ", ");
  return lang === "ar"
    ? `وجدت ${n} مطابقات في الكتالوج: ${names}. الإجمالي ${listingWord}، وكل التفاصيل توضيحية.`
    : `${n} matches from the catalogue: ${names}. ${listingWord} in total, every detail illustrative.`;
}

/**
 * The shipping answerer: deterministic, free, and labelled as simulated.
 *
 * Reuses `listProperties`, which respects the data seam, and the projection the
 * card renders. There is no prose to hallucinate because every sentence is a
 * template over fields that exist on the row.
 */
async function answerLocally(input: ConciergeInput): Promise<ConciergeAnswer> {
  const { message, lang } = input;
  const query = await conciergeQuery(message);
  const res = await listProperties({ ...query, page: 1, pageSize: MAX_CARDS });
  const cards = res.items.map((p) => toCard(p, lang));
  const t = getDictionary(lang);

  // A turn the vocabulary understood nothing in is not answered by the
  // catalogue: those rows are the whole inventory, not a match, and emitting
  // them next to "nothing matches" would claim an answer that does not exist.
  // An empty turn is the one case that legitimately shows everything — it is a
  // browse, not a question.
  const asked = message.trim().length > 0;
  const understood = Object.keys(query).length > 0;

  if (cards.length === 0 || (asked && !understood)) {
    return {
      text: `${t.common.conciergeNoMatchTitle} ${t.common.conciergeNoMatchBody} ${t.common.conciergeDemo}`,
      cards: [],
      query,
      simulated: true,
      noMatch: true,
    };
  }

  return {
    text: `${answerSentence(cards, lang, res.total)} ${t.common.conciergeDemo}`,
    cards,
    query,
    simulated: true,
    noMatch: false,
  };
}

export async function answerConcierge(req: ConciergeInput): Promise<ConciergeAnswer> {
  if (isConciergeRemote()) return answerFromProvider(req);
  return answerLocally(req);
}

/**
 * The optional path: one `fetch()` to any OpenAI-compatible chat endpoint named
 * by env. No SDK, no provider catalogue, no second key holder.
 *
 * Throws rather than degrading — a provider that fails is a failed answer, not
 * a silently local one, and the route maps the error to the network message the
 * visitor sees.
 *
 * Three details of the request are not negotiable, because they were each
 * observed failing against the real endpoint (NVIDIA NIM,
 * `integrate.api.nvidia.com/v1/chat/completions`):
 *
 * 1. **`model` is required.** Omitted, the response is `400 {"error":{"message":
 *    "model field is required","code":"missing_required_field"}}`. It is read
 *    from `CONCIERGE_MODEL`, not hardcoded: an env var is the one place a model
 *    id can change without a code change, and a missing one is a configuration
 *    error that must fail loudly rather than silently answer locally.
 * 2. **Unknown top-level fields are rejected, not ignored.** `x-atlas-context`
 *    sent at the top level returns `400 {"message":"Validation: Unsupported
 *    parameter(s): \`x-atlas-context\`"}`. The page context therefore travels as
 *    a system message, which every OpenAI-compatible endpoint accepts, instead
 *    of an extension field one provider happens to tolerate.
 * 3. **`max_tokens` bounds the answer, and a reasoning model spends part of it
 *    before replying.** NVIDIA's Nemotron models emit `reasoning_content` on
 *    every streamed frame before the first `content` frame, and those tokens
 *    count against the same budget — so 400 is generous enough to leave a real
 *    answer for the visitor rather than a truncated one.
 */
async function answerFromProvider(req: ConciergeInput): Promise<ConciergeAnswer> {
  const url = process.env.CONCIERGE_PROVIDER_URL!;
  const key = process.env.CONCIERGE_API_KEY!;
  const model = process.env.CONCIERGE_MODEL;
  if (!model) {
    throw new Error("CONCIERGE_MODEL is required when CONCIERGE_PROVIDER_URL and CONCIERGE_API_KEY are set");
  }

  const system = [
    "You are the Atlas concierge, a property search assistant for a real-estate site.",
    "Answer in the visitor's language, briefly, and name what you found in the catalogue.",
    req.context ? `The visitor is currently on: ${req.context}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      max_tokens: 400,
      messages: [
        { role: "system", content: system },
        ...(req.history ?? []).map((h) => ({ role: h.role, content: h.text })),
        { role: "user", content: req.message },
      ],
    }),
    signal: AbortSignal.timeout(27_000),
  });

  if (!res.ok) throw new Error(`Concierge provider ${res.status}: ${await res.text().then((t) => t.slice(0, 200))}`);

  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const text = data.choices?.[0]?.message?.content ?? "";
  if (!text) throw new Error("Concierge provider returned no message content");

  // The same retrieval grounds the provider's answer, so a card list exists on
  // both paths and the drawer does not branch on which one produced it.
  const query = await conciergeQuery(req.message);
  const rows = await listProperties({ ...query, page: 1, pageSize: MAX_CARDS });
  const cards = rows.items.map((p) => toCard(p, req.lang));

  return { text, cards, query, simulated: false, noMatch: rows.total === 0 };
}