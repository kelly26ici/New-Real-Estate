import { answerConcierge, validateConcierge, type ConciergeEvent } from "@/lib/api/concierge";
import { serializeQuery } from "@/lib/search";

/**
 * Ask the concierge. Streams the answer back as newline-delimited JSON.
 *
 * The body is a turn — the message, the locale, and at most six remembered
 * turns — and the response is three line types: `delta` chunks of prose, one
 * `cards` object, then a single `end`. The drawer accumulates the deltas and
 * renders the cards once, so the grid never passes through a partial state.
 *
 * No environment variables are required. With no provider configured the
 * answer comes from the local answerer, which is the configuration the site
 * ships in.
 *
 * This file deliberately exports nothing but `POST` and `maxDuration`. A
 * `runtime` export breaks the build under Cache Components (`cacheComponents:
 * true` in `next.config.ts`), and `dynamic`, `dynamicParams`, `revalidate` and
 * `fetchCache` are removed rather than merely deprecated. The Node runtime is
 * the default and is what this needs anyway.
 */
export const maxDuration = 30;

/** Requests per IP per window. Atlas has no rate limiting anywhere; this is the
 * first and it is in-memory, so on a multi-instance deployment the effective
 * limit is the instance count times this. It throttles a flood rather than
 * promising a ceiling, and the honest description of it is that one. */
const WINDOW_MS = 60_000;
const WINDOW_MAX = 10;

const hits = new Map<string, { count: number; reset: number }>();

function throttled(ip: string, now: number): boolean {
  const seen = hits.get(ip);
  if (!seen || now > seen.reset) {
    hits.set(ip, { count: 1, reset: now + WINDOW_MS });
    return false;
  }
  seen.count += 1;
  return seen.count > WINDOW_MAX;
}

/** The address the request arrived from. Behind a proxy the forwarding header
 * is the only one that describes the client, and a client can set it too — which
 * is why this throttles and does not authenticate anything. */
function clientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}

const encoder = new TextEncoder();

/** One `delta` per sentence, so the drawer shows prose arriving in readable
 * pieces rather than one block that appears all at once. */
function deltas(text: string): ConciergeEvent[] {
  const parts = text.split(/(?<=[.!?…])\s+/).filter(Boolean);
  return (parts.length ? parts : [text]).map((t) => ({ kind: "delta", text: t }));
}

export async function POST(request: Request) {
  if (throttled(clientIp(request), Date.now())) {
    return new Response(JSON.stringify({ ok: false, error: "rate_limited" }) + "\n", {
      status: 429,
      headers: { "content-type": "application/x-ndjson", "retry-after": String(WINDOW_MS / 1000) },
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "invalid_json" }) + "\n", {
      status: 400,
      headers: { "content-type": "application/x-ndjson" },
    });
  }

  if (!validateConcierge(body)) {
    return new Response(JSON.stringify({ ok: false, error: "validation" }) + "\n", {
      status: 422,
      headers: { "content-type": "application/x-ndjson" },
    });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ConciergeEvent) => controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      try {
        const answer = await answerConcierge(body);
        for (const d of deltas(answer.text)) send(d);
        send({ kind: "cards", items: answer.cards });
        // The filters the answer was built from, so the visitor can apply them.
        // Serialised by `serializeQuery`, the same function the listings page
        // reads with `parseQuery` — one vocabulary both directions, so the query
        // the concierge understood and the one the page applies are the same.
        send({ kind: "filters", query: serializeQuery(answer.query).toString() });
        send({ kind: "end", stop: "done", answerId: crypto.randomUUID() });
      } catch (error) {
        // A failed answer is not an empty one. The stream reports the stop
        // reason and the traceback goes to the log, so a provider outage is
        // visible as an outage rather than as a quiet answer.
        console.error("concierge answer failed", error);
        send({ kind: "end", stop: "error", answerId: crypto.randomUUID() });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson",
      // The response carries this visitor's answer. Caching it would show the
      // next visitor someone else's result.
      "cache-control": "no-store",
    },
  });
}