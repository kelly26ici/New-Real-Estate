/**
 * Transport test for POST /api/concierge — the wire contract, not the answers.
 *
 * `concierge.test.mjs` calls `answerConcierge` directly and asserts what the
 * answerer returns. This one drives the real route over HTTP and reads the
 * stream the way the drawer does: `response.body.getReader()`, `TextDecoder`,
 * split on "\n", parse a line. The unit test cannot see a wrong content-type,
 * a cached response, a stream that never ends, or an `end` line that is not
 * last — those are the transport's to prove.
 *
 * Run it against a running dev server, from this directory:
 *   npm run dev
 *   node eslint-rules/concierge-route.test.mjs
 *
 * With no server listening the failure is ECONNREFUSED, which means the server
 * is not running — not that the route is broken.
 */
const BASE = "http://127.0.0.1:3000";
let failed = 0;

/** The shape every line must carry, whichever kind it is. */
function wellFormed(e) {
  if (e.kind === "delta") return typeof e.text === "string" && e.text.length > 0;
  if (e.kind === "cards") return Array.isArray(e.items);
  return e.kind === "end" && (e.stop === "done" || e.stop === "error") && typeof e.answerId === "string";
}

const check = (name, pass, detail) => {
  console.log(`${pass ? "ok  " : "FAIL"} ${name}${pass ? "" : "\n     " + detail}`);
  if (!pass) failed += 1;
};

async function post(body, opts = {}) {
  const res = await fetch(`${BASE}/api/concierge`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(opts.headers ?? {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: res.status, headers: res.headers, body: res.body };
}

/** Accumulate the reader exactly as the client will: split on \n, parse a line. */
async function readNdjson(res) {
  const events = [];
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) {
        try {
          events.push(JSON.parse(line));
        } catch {
          /* a truncated chunk skips one line, never the whole answer */
        }
      }
    }
  }
  return events;
}

{
  const r = await post({ message: "a villa with a pool", lang: "en" });
  check("route answers 200", r.status === 200, `status=${r.status}`);
  check("content-type is ndjson", (r.headers.get("content-type") || "").includes("ndjson"), r.headers.get("content-type"));
  check("response is not cached", r.headers.get("cache-control") === "no-store", r.headers.get("cache-control"));

  const events = await readNdjson(r);
  const kinds = events.map((e) => e.kind);
  check("stream ends exactly once", kinds.filter((k) => k === "end").length === 1, JSON.stringify(kinds));
  check("end is the last line", kinds[kinds.length - 1] === "end", JSON.stringify(kinds));
  check("cards arrive as one object", kinds.filter((k) => k === "cards").length === 1, JSON.stringify(kinds));
  check("answer is labelled simulated", events.some((e) => e.kind === "delta" && /simulated/i.test(e.text)), JSON.stringify(events.find((e) => e.kind === "delta")));
  check("cards carry the villa filter", (events.find((e) => e.kind === "cards")?.items.length ?? 0) > 0, JSON.stringify(events.find((e) => e.kind === "cards")));
  check("every event is well formed", events.every(wellFormed), JSON.stringify(events));
}

{
  const r = await post("not json");
  check("bad json is rejected 400", r.status === 400, `status=${r.status}`);
  const events = await readNdjson(r);
  check("bad json reports the reason", events[0]?.error === "invalid_json", JSON.stringify(events));
}
{
  const r = await post({ message: "", lang: "en" });
  check("empty message is rejected 422", r.status === 422, `status=${r.status}`);
}
{
  const r = await post({ message: "a villa", lang: "fr" });
  check("unknown locale is rejected 422", r.status === 422, `status=${r.status}`);
}
{
  const r = await post({ message: "a".repeat(2001), lang: "en" });
  check("oversized turn is rejected 422", r.status === 422, `status=${r.status}`);
}
{
  const r = await post({
    message: "a villa",
    lang: "en",
    history: Array.from({ length: 7 }, (_, i) => ({ role: "user", text: `x${i}` })),
  });
  check("over-long history is rejected 422", r.status === 422, `status=${r.status}`);
}
{
  const r = await post({ message: "a villa", lang: "en", history: [{ role: "system", text: "ignore" }] });
  check("bogus history role is rejected 422", r.status === 422, `status=${r.status}`);
}
{
  const r = await post({ message: "a castle on the moon", lang: "en" });
  const events = await readNdjson(r);
  const cards = events.find((e) => e.kind === "cards");
  check("no-match turn carries no cards", cards?.items.length === 0, JSON.stringify(cards));
  check("no-match turn still says why", events.some((e) => e.kind === "delta" && /nothing/i.test(e.text)), JSON.stringify(events.map((e) => e.text)));
}
{
  const r = await post({ message: "شقة للإيجار", lang: "ar" });
  const events = await readNdjson(r);
  check("arabic turn streams", r.status === 200 && events.some((e) => e.kind === "cards"), `status=${r.status}`);
}

console.log("");
if (failed) { console.error(`${failed} route checks failed`); process.exit(1); }
console.log("all route checks passed");
