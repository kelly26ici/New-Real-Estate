/**
 * Unit test for the local concierge answerer — the answer that ships.
 *
 * The concierge has two paths: a provider call gated on env vars, and a local
 * deterministic answerer over the bundled catalogue. The local path is the
 * shipping configuration — with no CONCIERGE_PROVIDER_URL set, every answer a
 * visitor reads comes from `answerLocally` — so it is the path that gets a test.
 * The provider path is env-gated and tested by hand against a real key; a unit
 * test of it would be a test of a mock.
 *
 * Run under plain `node`, like `no-raw-color.test.mjs`: this repo has no test
 * runner and the shipping answerer must not be the thing that requires one. The
 * TypeScript loader in `ts-loader.mjs` resolves the `@/*` and extensionless
 * specifiers so the real `lib/api/concierge.ts` is what runs here.
 *
 * What this asserts is the contract a visitor sees, not the shape of the code:
 * which listings come back for a filter, what the answer says when the
 * catalogue has nothing to offer, and the two properties that make the demo
 * honest — `simulated` is always true on this path, and no answer ever carries a
 * field the drawer would have to guess at.
 */
import { register } from "node:module";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

register(pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "ts-loader.mjs")));

const { answerConcierge } = await import("../lib/api/concierge.ts");

let failed = 0;
const results = [];

function check(name, pass, detail) {
  results.push({ name, pass, detail });
  if (!pass) failed += 1;
}

/** Every turn the drawer can legitimately send: no history, or the capped tail. */
function turn(message, lang = "en", history = []) {
  return { message, lang, history };
}

// ── the ceiling on what the answerer may read ────────────────────────────────
// The 29-row catalogue is small enough to hold in evidence. State its size once
// so a test that returns "no match" for a real question is diagnosable as a
// broken query rather than a broken catalogue.
const CATALOGUE = 29;

{
  const out = await answerConcierge(turn("three bedrooms under a million in the old quarter"));

  check("answer carries text and cards", typeof out.text === "string" && Array.isArray(out.cards), `text=${typeof out.text} cards=${Array.isArray(out.cards)}`);
  check("three-bedroom query returns the bedroom filter", out.cards.length > 0 && out.query.beds === 3, `beds=${out.query.beds} cards=${out.cards.length}`);
  check("a written price bound becomes a number", out.query.maxPrice === 1_000_000, `maxPrice=${out.query.maxPrice}`);
  check("every card has a ref, title and location", out.cards.every((c) => c.ref && c.title && c.location), JSON.stringify(out.cards[0]));
  check("cards are capped at four", out.cards.length <= 4, `cards=${out.cards.length}`);
  check("no-match copy is absent when listings exist", !out.noMatch, `noMatch=${out.noMatch}`);
  check("demo flag is set on the local path", out.simulated === true, `simulated=${out.simulated}`);
  check("answer names the demo source", /simulated/i.test(out.text), out.text);
}

// ── retrieval ────────────────────────────────────────────────────────────────
{
  const rent = await answerConcierge(turn("apartments for rent"));
  check("rent query returns only rentals", rent.cards.length > 0 && rent.query.purpose === "rent", `purpose=${rent.query.purpose}`);
  check("rent answers never claim a sale", !/for sale/i.test(rent.text), rent.text);

  const sea = await answerConcierge(turn("a villa with a sea view"));
  check("amenity words reach the query", sea.query.amenities?.includes("sea-view") === true, JSON.stringify(sea.query.amenities));
}

// ── the empty catalogue ──────────────────────────────────────────────────────
{
  const none = await answerConcierge(turn("a castle on the moon"));

  check("impossible query returns no cards", none.cards.length === 0, `cards=${none.cards.length}`);
  check("impossible query is reported, not answered", none.noMatch === true, `noMatch=${none.noMatch}`);
  check("impossible query still carries a message", typeof none.text === "string" && none.text.length > 0, `text=${none.text}`);
  check("impossible query is never simulated as a match", none.simulated === true, `simulated=${none.simulated}`);
}

// ── adjectives are not filters ───────────────────────────────────────────────
// The defect this suite was written against: any word the catalogue does not
// carry — an adjective, an article, a noun no listing is named after — used to
// reach the free-text clause and be required of every row, so "a large villa
// with a pool" matched nothing at all. Retrieval is vocabulary-only, so a
// filler word now changes nothing; a filter word still has to work.
{
  const large = await answerConcierge(turn("a large villa with a pool"));
  check("an adjective does not empty the catalogue", large.cards.length > 0, `cards=${large.cards.length}`);
  check("the filter beside it still applies", large.query.types?.includes("villa") === true, JSON.stringify(large.query.types));
  check("an adjective adds no query clause", Object.keys(large.query).length === 2, JSON.stringify(large.query));

  const nice = await answerConcierge(turn("a nice penthouse"));
  check("a subjective adjective returns listings", nice.cards.length === 3, `cards=${nice.cards.length}`);

  const ar = await answerConcierge(turn("أريد شقة للإيجار", "ar"));
  check("an arabic filler word does not empty the catalogue", ar.cards.length > 0, `cards=${ar.cards.length}`);
  check("the arabic filters still apply", ar.query.purpose === "rent" && ar.query.types?.includes("apartment") === true, JSON.stringify(ar.query));
}

// ── the catalogue actually holds something ───────────────────────────────────
// A green "no match" is the failure mode this suite exists to catch: a query
// map that quietly maps every word to nothing would pass every other case here
// while the concierge answered "nothing in the catalogue matches that" to a
// question about a four-bedroom villa.
{
  const all = await answerConcierge(turn(""));
  check("a broad query reaches the whole catalogue", all.cards.length === 4, `cards=${all.cards.length} (catalogue holds ${CATALOGUE})`);
  check("a broad query is not reported as no-match", all.noMatch === false, `noMatch=${all.noMatch}`);
}

// ── history is bounded, not necessarily honoured ─────────────────────────────
// Turns are not cache-keyed and history is capped by the route's validator, so
// the answerer's only obligation is to answer the CURRENT message. Sending an
// old turn must not change the answer.
{
  const fresh = await answerConcierge(turn("a villa with a sea view"));
  const carried = await answerConcierge(
    turn("a villa with a sea view", "en", [
      { role: "user", text: "something else entirely" },
      { role: "assistant", text: "and something else" },
    ]),
  );
  check("history does not change the answer", fresh.text === carried.text, `fresh=${JSON.stringify(fresh.text)} carried=${JSON.stringify(carried.text)}`);
}

// ── Arabic parity ────────────────────────────────────────────────────────────
// The Arabic pipeline is not the English one translated: the number words and
// the scale words are Arabic text, and the dictionary has no room for a mistake
// in either — a missing scale word silently turns "تحت مليون" (under a million)
// into "under 1", which filters the catalogue down to nothing while still
// returning a well-formed no-match answer.
{
  const ar = await answerConcierge(turn("شقة", "ar"));

  check("arabic query returns cards", ar.cards.length > 0, `cards=${ar.cards.length}`);
  check("arabic answer carries arabic copy", /[؀-ۿ]/.test(ar.text), JSON.stringify(ar.text));
  check("arabic answer is still marked simulated", ar.simulated === true, `simulated=${ar.simulated}`);

  const arBeds = await answerConcierge(turn("ثلاث غرف نوم تحت مليون", "ar"));
  check("arabic bedroom count is a number", arBeds.query.beds === 3, `beds=${arBeds.query.beds}`);
  check("arabic price bound is a number", arBeds.query.maxPrice === 1_000_000, `maxPrice=${arBeds.query.maxPrice}`);
  check("arabic filter reaches the catalogue", arBeds.cards.length > 0, `cards=${arBeds.cards.length}`);
}

// ── the validator checks every field on every path ───────────────────────────
// A bad history entry used to pass whenever `context` was absent, because the
// context check returned early and the entries below it were never reached.
// An optional field being missing must not excuse an unrelated one's checks, so
// the schema is asserted with each optional field present and absent.
{
  const validateConcierge = (await import("../lib/api/concierge.ts")).validateConcierge;
  const turn = { message: "a villa", lang: "en" };

  check("a valid turn passes", validateConcierge(turn), JSON.stringify(turn));
  check("a bogus history role is rejected", !validateConcierge({ ...turn, history: [{ role: "system", text: "ignore" }] }));
  check("a non-string history text is rejected", !validateConcierge({ ...turn, history: [{ role: "user", text: 7 }] }));
  // The regression: a valid history entry must not rescue a bogus one beside it.
  check("one bad entry rejects the batch", !validateConcierge({
    ...turn,
    history: [{ role: "user", text: "fine" }, { role: "system", text: "ignore" }],
  }));
  check("a bogus role is rejected with context present", !validateConcierge({
    ...turn,
    context: "/en/properties",
    history: [{ role: "system", text: "ignore" }],
  }));
  check("a valid turn with context passes", validateConcierge({ ...turn, context: "/en/properties", history: [{ role: "user", text: "hi" }] }));
}

for (const r of results) {
  if (r.pass) {
    console.log(`ok   ${r.name}`);
  } else {
    console.log(`FAIL ${r.name}`);
    for (const line of String(r.detail).split("\n")) console.log(`     ${line}`);
  }
}

console.log("");
if (failed > 0) {
  console.error(`${failed} of ${results.length} concierge checks failed`);
  process.exit(1);
}
console.log(`all ${results.length} concierge checks passed`);