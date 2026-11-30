"use client";

import type { ChatModelAdapter } from "@assistant-ui/react";
import type { Locale } from "@/lib/i18n/config";
import {
  MAX_CARDS,
  MAX_HISTORY,
  type ConciergeCard,
  type ConciergeEvent,
  type ConciergeTurn,
} from "@/lib/api/concierge";

/**
 * The concierge answerer as a `ChatModelAdapter`.
 *
 * The adapter is the only thing that changes on the way from the hand-rolled
 * drawer to assistant-ui: it speaks the NDJSON protocol `app/api/concierge`
 * already emits, and every other concern — threading, branching, editing,
 * regeneration, cancellation, the composer UI — is the runtime's.
 *
 * Three rules of `LocalRuntime` streaming that shape this file:
 *
 * 1. **Yield the cumulative text, not the delta.** Each yield replaces the
 *    previous content. Yielding `prose` after appending a sentence grows the
 *    part; yielding the sentence alone would make the message shrink to one
 *    sentence on every chunk.
 * 2. **A part reports `status.type === "running"` only while it is the last
 *    part of the message.** So a part is appended the moment it has content,
 *    never reserved in advance — an empty trailing text part would mark the
 *    preceding one complete while it is still streaming.
 * 3. **The cards must be a part, not metadata after the stream.** The
 *    generator's declared return type is `void`, so nothing appended after the
 *    last yield can reach the message. They are emitted as one `tool-call`
 *    part whose result is the card array, which also gives them a renderer to
 *    hook into (`MessagePrimitive.Parts` dispatches on `type`).
 *
 * The error contract matches the route it consumes: a failed status, a stream
 * that closed without an `end` line, and a malformed body each throw. The
 * runtime converts a throw into `status: incomplete / reason: error` on the
 * message and re-renders it there, so a failed answer is a visible failure
 * rather than a short one.
 *
 * `run` also receives the merged model context, whose `system` field is every
 * `useAssistantInstructions` and `useAssistantContext` in the tree joined with
 * blank lines. That is what the route accepts as the page context, so it is
 * forwarded verbatim: no client-side interpretation, no second source of truth
 * for what the visitor is looking at. It is read at send time, so it describes
 * the page at the moment the question was asked.
 */

/** Tool name the cards are emitted under. It names a data shape, not a callable
 * tool: no function of this name is ever executed, which is why `args` is an
 * object and the result carries the payload. */
const CARDS_TOOL = "atlas_cards";

/** Data-part name the understood filters are emitted under.
 *
 * A `data` part rather than a second tool-call part, deliberately: a tool-call
 * part announces a call the runtime may execute and offers `addResult` and
 * `resume` for the result, none of which is true here — the filters are a value
 * the visitor acts on, not a call. `data` is the assistant-message part type
 * that exists for exactly that: a host-attached payload, dispatched through
 * `components.data.by_name` by `name`. */
const FILTERS_TOOL = "atlas_filters";

/** What the adapter needs beyond the message list: the locale (the answerer
 * reads it, and the URL is the only place it is recorded) and the abort signal
 * (already supplied by the runtime as `abortSignal`). */
export type ConciergeAdapterOptions = {
  lang: Locale;
};

/** The merged model context the runtime hands `run`, minus the fields the
 * concierge has no use for. `system` is the merged output of every
 * `useAssistantInstructions` and `useAssistantContext` in the tree — one string,
 * read at send time — which is what the route accepts as the page context. The
 * concierge registers no tools, so `tools` is always absent. */
type RunContext = { system?: string | undefined };

/** The thread as the runtime passes it: a list of messages, each a list of
 * parts. Both readers below walk it the same way, so the shape is named once
 * here rather than repeated inline at each signature. */
type RunMessages = readonly { role: string; content: readonly { type: string; text?: string }[] }[];

/** One turn of history, in the order the route expects (oldest first). */
function historyOf(messages: RunMessages): ConciergeTurn[] {
  const turns: ConciergeTurn[] = [];
  for (const m of messages) {
    if (m.role !== "user" && m.role !== "assistant") continue;
    const text = m.content
      .filter((p): p is { type: "text"; text: string } => p.type === "text")
      .map((p) => p.text)
      .join("");
    if (text) turns.push({ role: m.role, text });
  }
  // The route caps history; the newest turns are the ones the current message
  // continues, so they are the ones worth sending.
  return turns.slice(-MAX_HISTORY);
}

/** The turn that is being answered: the last user message, which is what the
 * composer submitted. The runtime has already stored it, so it is the last
 * element of the thread. */
function lastUserText(messages: RunMessages): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "user") continue;
    const text = m.content.filter((p) => p.type === "text").map((p) => p.text ?? "").join("");
    if (text.trim()) return text;
  }
  return "";
}

/** Parse one NDJSON line. A line that is not JSON is a stream corruption, not
 * an empty result: it throws rather than being skipped, because skipping it
 * silently would let a truncated stream finish as an answer. */
function parseEvent(line: string): ConciergeEvent {
  try {
    return JSON.parse(line) as ConciergeEvent;
  } catch (cause) {
    throw new Error(`concierge stream sent a line that is not JSON: ${line.slice(0, 80)}`, { cause });
  }
}

export function createConciergeAdapter({ lang }: ConciergeAdapterOptions): ChatModelAdapter {
  return {
    async *run({ messages, abortSignal, context }: { messages: RunMessages; abortSignal: AbortSignal; context: RunContext }) {
      const message = lastUserText(messages);
      if (!message) throw new Error("concierge run started with no user message");

      const res = await fetch("/api/concierge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, lang, history: historyOf(messages), context: context.system }),
        signal: abortSignal,
      });

      if (!res.ok || !res.body) {
        // The route's error bodies are NDJSON `{ok:false,error}`. Read one so
        // the message says which limit was hit (rate_limited, validation)
        // rather than a bare status number.
        let reason = `HTTP ${res.status}`;
        try {
          const text = await res.text();
          const parsed = JSON.parse(text.split("\n").find(Boolean) ?? "") as { error?: string };
          if (parsed.error) reason = parsed.error;
        } catch {
          // A body that is not the documented shape is still a failed request,
          // reported with the status alone.
        }
        throw new Error(`concierge request failed: ${reason}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";

      let prose = "";
      let cards: ConciergeCard[] | null = null;
      let filters: string | null = null;
      let failed = false;
      let seenEnd = false;

      /** Cumulative text first, then the cards part once they have arrived, so
       * the text part is never the trailing part while prose is still opening.
       * The filters part goes between them, ahead of the cards, so the last part
       * is unchanged by its presence: `MessagePrimitive.Parts` re-renders the
       * empty slot when the last part is neither text nor reasoning. */
      const content = () => [
        ...(prose ? [{ type: "text" as const, text: prose }] : []),
        ...(filters
          ? [{ type: "data" as const, name: FILTERS_TOOL, data: { query: filters } }]
          : []),
        ...(cards
          ? [
              {
                type: "tool-call" as const,
                toolCallId: CARDS_TOOL,
                toolName: CARDS_TOOL,
                args: {},
                argsText: "{}",
                result: cards,
              },
            ]
          : []),
      ];

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });

        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;

          const e = parseEvent(line);
          if (e.kind === "delta") {
            prose += e.text;
            yield { content: content() };
          } else if (e.kind === "cards") {
            cards = e.items.slice(0, MAX_CARDS);
            yield { content: content() };
          } else if (e.kind === "filters") {
            // An empty query means the turn mapped to no filters, so there is
            // nothing to apply. Only a non-empty one becomes a part, so the
            // renderer never has to decide what an empty control does.
            if (e.query) {
              filters = e.query;
              yield { content: content() };
            }
          } else {
            seenEnd = true;
            failed = e.stop === "error";
          }
        }
      }

      // The contract the route documents: `end` is always the last line. A
      // stream that stops before it has said nothing about the outcome, and
      // treating the partial prose as the answer would be a failure presented
      // as an answer.
      if (!seenEnd) throw new Error("concierge stream ended without an end event");

      if (failed) throw new Error("concierge answer failed");
    },
  };
}