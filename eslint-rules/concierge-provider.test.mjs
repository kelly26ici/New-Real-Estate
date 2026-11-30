/**
 * The provider path's request contract.
 *
 * `concierge.test.mjs` covers the local answerer that ships; this covers
 * `answerFromProvider`, which had no test at all — and so carried two defects
 * that only a request-level assertion could have caught:
 *
 *   1. No `model` field, which the real endpoint rejects with
 *      400 "model field is required".
 *   2. The page context sent as a top-level `x-atlas-context` field, which the
 *      real endpoint rejects with 400 "Unsupported parameter(s)".
 *
 * Both were proved against NVIDIA NIM by hand before this file existed. The
 * defects are reproduced here as assertions rather than being remembered in a
 * comment, so a regression fails CI instead of waiting for someone to curl.
 *
 * The technique is a local wire spy: `answerConcierge` does a real
 * `fetch(url, …)` to the URL in `CONCIERGE_PROVIDER_URL`, so pointing that at a
 * local server makes the real production code emit its real request. Nothing is
 * mocked — the spy reads the actual bytes this module sends, then answers with
 * a minimal valid OpenAI response so the function returns an answer.
 *
 * Run under plain `node`, like its siblings:
 *   node eslint-rules/concierge-provider.test.mjs
 */
import { register } from "node:module";
import path from "node:path";
import http from "node:http";
import { pathToFileURL, fileURLToPath } from "node:url";

register(pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "ts-loader.mjs")));

const results = [];
let failed = 0;
const check = (name, pass, detail) => {
  results.push({ name, pass, detail });
  if (!pass) failed += 1;
};

/**
 * Start a spy, run `fn`, and stop it. Every request the module makes is recorded
 * verbatim, and every request is answered with `reply` — so a single run can
 * assert both what was sent and how the module handles the answer.
 */
async function withSpy(reply, fn) {
  const received = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received.push({
        method: req.method,
        path: req.url,
        authorization: req.headers.authorization,
        contentType: req.headers["content-type"],
        body: body ? JSON.parse(body) : null,
      });
      res.writeHead(reply.status ?? 200, { "content-type": "application/json" });
      res.end(JSON.stringify(reply.json));
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  process.env.CONCIERGE_PROVIDER_URL = `http://127.0.0.1:${port}/v1/chat/completions`;
  process.env.CONCIERGE_API_KEY = "test-key";
  try {
    await fn(received);
  } finally {
    // `fetch` keeps the socket open, and `server.close` waits for it, so the
    // connections are dropped before closing or the run would hang forever.
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

/** A valid chat completion, so the module under test can finish. */
const ok = (content) => ({
  status: 200,
  json: { choices: [{ message: { role: "assistant", content } }] },
});

const { answerConcierge, isConciergeRemote } = await import("../lib/api/concierge.ts");

// ── gating ───────────────────────────────────────────────────────────────────
// The provider path is only taken when it can succeed. A configuration missing
// any of the three variables must answer locally, not fail every request —
// because the endpoint rejects a request without `model` with a hard 400, and a
// visitor must never see an outage caused by a missing env var.
{
  const turn = () => ({ message: "a villa with a sea view", lang: "en" });

  const saved = { ...process.env };
  const cases = [
    ["nothing set", () => { process.env.CONCIERGE_PROVIDER_URL = ""; process.env.CONCIERGE_API_KEY = ""; process.env.CONCIERGE_MODEL = ""; }, false],
    ["url only", () => { process.env.CONCIERGE_PROVIDER_URL = "http://x/v1/chat/completions"; process.env.CONCIERGE_API_KEY = ""; process.env.CONCIERGE_MODEL = ""; }, false],
    ["url and key, no model", () => { process.env.CONCIERGE_PROVIDER_URL = "http://x/v1/chat/completions"; process.env.CONCIERGE_API_KEY = "k"; process.env.CONCIERGE_MODEL = ""; }, false],
    ["all three", () => { process.env.CONCIERGE_PROVIDER_URL = "http://x/v1/chat/completions"; process.env.CONCIERGE_API_KEY = "k"; process.env.CONCIERGE_MODEL = "m"; }, true],
    ["url, key, model", () => { process.env.CONCIERGE_PROVIDER_URL = ""; process.env.CONCIERGE_API_KEY = "k"; process.env.CONCIERGE_MODEL = "m"; }, false],
  ];
  for (const [name, apply, expected] of cases) {
    apply();
    check(`provider path ${expected ? "on" : "off"}: ${name}`, isConciergeRemote() === expected, `isConciergeRemote=${isConciergeRemote()}`);
  }

  // A half-configured concierge answers locally and says so, rather than
  // failing every question a visitor asks.
  process.env.CONCIERGE_PROVIDER_URL = "http://127.0.0.1:1/v1/chat/completions";
  process.env.CONCIERGE_API_KEY = "k";
  process.env.CONCIERGE_MODEL = "";
  const local = await answerConcierge(turn());
  check("url and key with no model answers locally", local.simulated === true, `simulated=${local.simulated}`);

  Object.assign(process.env, saved);
}

// ── the request body ─────────────────────────────────────────────────────────
{
  process.env.CONCIERGE_MODEL = "nvidia/nemotron-3-ultra-550b-a55b";
  await withSpy(ok("A sea-view villa suits a family looking for a view."), async (received) => {
    await answerConcierge({ message: "a villa with a sea view", lang: "en" });

    const body = received[0].body;

    check("model is sent", typeof body.model === "string" && body.model.length > 0, `model=${JSON.stringify(body.model)}`);
    check("model comes from env", body.model === "nvidia/nemotron-3-ultra-550b-a55b", `model=${body.model}`);

    check("the key is sent as a bearer token", received[0].authorization === "Bearer test-key", received[0].authorization);

    check("history precedes the current turn",
      body.messages.at(-1).role === "user" && body.messages.at(-1).content === "a villa with a sea view",
      JSON.stringify(body.messages.at(-1)));

    check("a system message is always present",
      body.messages[0].role === "system" && typeof body.messages[0].content === "string",
      JSON.stringify(body.messages[0]));

    check("max_tokens bounds the answer", body.max_tokens === 400, `max_tokens=${body.max_tokens}`);

    check("no unknown top-level fields are sent",
      ["model", "max_tokens", "messages"].every((k) => k in body) &&
        Object.keys(body).length === 3,
      `keys=${JSON.stringify(Object.keys(body))}`);
  });

  // With CONCIERGE_MODEL set, the real module performs the real round trip.
  process.env.CONCIERGE_MODEL = "nvidia/nemotron-3-ultra-550b-a55b";
  await withSpy(ok("A sea-view villa suits a family looking for a view."), async (received) => {
    const answer = await answerConcierge({
      message: "a villa with a sea view",
      lang: "en",
      history: [
        { role: "user", text: "hello" },
        { role: "assistant", text: "hi" },
      ],
    });

    check("provider answer is not marked simulated", answer.simulated === false, `simulated=${answer.simulated}`);
    check("provider answer carries the response text", answer.text === "A sea-view villa suits a family looking for a view.", JSON.stringify(answer.text));
    check("provider answer still grounds the cards", Array.isArray(answer.cards), JSON.stringify(answer.cards));

    const body = received[0].body;
    check("history is forwarded in order",
      body.messages[1].content === "hello" && body.messages[2].content === "hi",
      JSON.stringify(body.messages.slice(0, 3)));

    check("every message role is one the endpoint accepts",
      body.messages.every((m) => m.role === "system" || m.role === "user" || m.role === "assistant"),
      JSON.stringify(body.messages.map((m) => m.role)));
  });
  process.env.CONCIERGE_MODEL = "";
}

// ── the page context ─────────────────────────────────────────────────────────
// The defect: the context was sent as a top-level `x-atlas-context` field,
// which the real endpoint rejects outright. It is now part of the system
// message, which every OpenAI-compatible endpoint accepts.
{
  process.env.CONCIERGE_MODEL = "nvidia/nemotron-3-ultra-550b-a55b";
  await withSpy(ok("On that page, start with the three-bedroom listings."), async () => {
    await answerConcierge({
      message: "what should I look at first?",
      lang: "en",
      context: "en /properties?beds=3&purpose=sale",
    });
  });

  await withSpy(ok("Here are the rentals."), async (received) => {
    const before = await answerConcierge({ message: "hello", lang: "en", context: "en /properties?beds=3" });
    const body = received[0].body;
    const system = body.messages[0];

    check("the context reaches the provider inside the system message",
      system.role === "system" && system.content.includes("en /properties?beds=3"),
      JSON.stringify(system));
    check("the context is not sent as a top-level field",
      !("x-atlas-context" in body),
      `keys=${JSON.stringify(Object.keys(body))}`);
    check("the context does not become a user turn",
      body.messages.filter((m) => m.role === "user").length === 1,
      JSON.stringify(body.messages.map((m) => m.role)));
    check("the answer is still produced", before.text.length > 0, JSON.stringify(before.text));
  });
  process.env.CONCIERGE_MODEL = "";
}

// ── failures are failures ────────────────────────────────────────────────────
// A provider that errors must surface as an error, never as a local answer and
// never as an empty one.
{
  process.env.CONCIERGE_MODEL = "nvidia/nemotron-3-ultra-550b-a55b";

  await withSpy({ status: 400, json: { error: { message: "model field is required" } } }, async () => {
    let threw = null;
    try {
      await answerConcierge({ message: "a villa", lang: "en" });
    } catch (error) {
      threw = error;
    }
    check("a 400 is thrown, not converted to a local answer", threw instanceof Error, `threw=${threw}`);
    check("the provider status is in the message", threw && /400/.test(threw.message), threw && threw.message);
  });

  await withSpy({ status: 401, json: { error: { message: "invalid api key" } } }, async () => {
    let threw = null;
    try {
      await answerConcierge({ message: "a villa", lang: "en" });
    } catch (error) {
      threw = error;
    }
    check("a 401 is thrown", threw instanceof Error && /401/.test(threw.message), threw && threw.message);
  });

  await withSpy({ status: 200, json: { choices: [{ message: { content: "" } }] } }, async () => {
    let threw = null;
    try {
      await answerConcierge({ message: "a villa", lang: "en" });
    } catch (error) {
      threw = error;
    }
    check("an empty answer is thrown, not returned as text", threw instanceof Error, `threw=${threw}`);
  });

  // A missing CONCIERGE_MODEL with the gate bypassed (which cannot happen
  // through `answerConcierge`, but can if `isConciergeRemote` is ever loosened)
  // must fail loudly rather than send a model-less request.
  process.env.CONCIERGE_MODEL = "";
  await withSpy(ok("should never be reached"), async (received) => {
    let threw = null;
    try {
      // Directly exercise the configured-but-model-less path via the public
      // entry: isConciergeRemote() must hold it off, so this answers locally.
      const out = await answerConcierge({ message: "a villa", lang: "en" });
      check("no request is made without a model", received.length === 0, `requests=${received.length}`);
      check("the local path labels itself", out.simulated === true, `simulated=${out.simulated}`);
    } catch (error) {
      threw = error;
      check("no request is made without a model", received.length === 0, `requests=${received.length}`);
    }
    if (threw) check("a model-less configuration does not throw", false, String(threw));
  });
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
  console.error(`${failed} of ${results.length} provider checks failed`);
  process.exit(1);
}
console.log(`all ${results.length} provider checks passed`);