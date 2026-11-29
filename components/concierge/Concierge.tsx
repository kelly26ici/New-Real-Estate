"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, Sparkles, Square } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { useApp } from "@/components/providers/AppProvider";
import { useFormat } from "@/lib/hooks";
import Link from "next/link";
import { MAX_CARDS, MAX_HISTORY, type ConciergeCard, type ConciergeEvent, type ConciergeTurn } from "@/lib/api/concierge";

/** Turns kept in the drawer. The route rejects a longer history, so the cap is
 * the route's, not a second number to keep in step. */
const MAX_TURNS = MAX_HISTORY;

/** One line of the transcript: either a visitor's turn or the answer so far. */
type Msg =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; cards: ConciergeCard[]; error: boolean };

export function Concierge({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, href, lang } = useApp();
  const f = useFormat();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  /** The answer currently streaming, kept apart from the settled transcript.
   * Accumulating prose by re-deriving it from the message list on every delta
   * is where the index bookkeeping goes wrong; one string that grows is not. */
  const [live, setLive] = useState<{ text: string; cards: ConciergeCard[] } | null>(null);

  const shown: Msg[] = useMemo(
    () => (live ? [...msgs, { role: "assistant", text: live.text, cards: live.cards, error: false }] : msgs),
    [msgs, live],
  );

  /** Older turns fall off the end. Saying so is the difference between a short
   * memory and a missing one; a visitor who is told nothing has no way to know
   * the drawer forgot the first question they asked. */
  const trimmed = msgs.length >= MAX_TURNS;

  // A drawer that will not scroll to what it just said is a drawer that looks
  // stuck after the first answer. Scroll on the log element itself, which is the
  // one with `overflow-auto`, not on the dialog.
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [shown]);

  // A fetch still reading after the drawer unmounts is a request nobody is
  // waiting for. Abort on unmount.
  useEffect(() => () => abort.current?.abort(), []);

  const ask = useCallback(async (text: string) => {
    const clean = text.trim();
    if (!clean || busy) return;
    setBusy(true);
    setDraft("");
    const asked: Msg = { role: "user", text: clean };
    setMsgs((m) => [...m, asked].slice(-MAX_TURNS));

    const controller = new AbortController();
    abort.current = controller;
    const history: ConciergeTurn[] = msgs.map((m) => ({ role: m.role, text: m.text })).slice(-MAX_TURNS);

    // Declared outside the try so the catch reads the same variables the stream
    // wrote. Reading them from state instead would read a stale closure: the
    // `ask` running now was created on the render before the deltas landed.
    let prose = "";
    let cards: ConciergeCard[] = [];
    let stopped = false;

    /** Exactly one branch decides what the turn settles as. Nothing is written
     * to the transcript until that decision is made, so a partial stream is
     * never committed as a finished answer. */
    const settle = (error: boolean, message: string, items: ConciergeCard[]): Msg => ({
      role: "assistant",
      text: message,
      cards: items,
      error,
    });

    let settled: Msg | null = null;
    try {
      const res = await fetch("/api/concierge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: clean, lang, history }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) throw new Error(`status ${res.status}`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let seenEnd = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          let e: ConciergeEvent;
          try {
            e = JSON.parse(line) as ConciergeEvent;
          } catch {
            continue; // a truncated chunk drops one line, never the whole answer
          }
          if (e.kind === "delta") {
            prose += e.text;
            setLive({ text: prose, cards });
          }
          if (e.kind === "cards") {
            cards = e.items;
            setLive({ text: prose, cards });
          }
          if (e.kind === "end") {
            seenEnd = true;
            stopped = e.stop === "error";
          }
        }
      }
      // A stream that closes without an `end` line says nothing about the
      // outcome. Showing the partial prose as a finished answer would be a
      // failure dressed as success.
      if (!seenEnd) throw new Error("stream ended without an end event");
      settled = settle(stopped, prose, cards);
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        // The visitor stopped it: the prose that already arrived is real and
        // stays. Whether the answer completed is unknown and is not asserted.
        settled = settle(false, prose, cards);
      } else {
        console.error("concierge request failed", err);
        settled = settle(true, t.common.conciergeNetwork, []);
      }
    } finally {
      abort.current = null;
      setBusy(false);
      setLive(null);
      if (settled) setMsgs((m) => [...m, settled as Msg].slice(-MAX_TURNS));
    }
  }, [busy, msgs, t.common]);

  const stop = () => abort.current?.abort();

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void ask(draft);
  };

  return (
    <Modal open={open} onClose={onClose} title={t.common.concierge} className="w-[min(94vw,760px)]">
      <div className="grid h-[min(76dvh,640px)] grid-rows-[auto_1fr_auto]">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-2.5">
          <span className="annot !text-copper">
            <Sparkles size={13} className="inline" aria-hidden /> {t.common.conciergeDemo}
          </span>
          <Link href={href("/properties")} onClick={onClose} className="annot !text-copper">{t.common.viewAll}</Link>
        </div>

        {/* The answer stream. `role="log"` + `aria-live="polite"` is what makes
            a screen reader hear the answer land without announcing every delta. */}
        <div ref={logRef} role="log" aria-live="polite" aria-label={t.common.concierge} className="min-h-0 overflow-auto px-5 py-4">
          {shown.length === 0 && (
            <div className="grid gap-3 py-10 text-center">
              <p className="display h-sm text-balance">{t.common.conciergeEmptyTitle}</p>
              <p className="mx-auto max-w-sm text-sm text-soft">{t.common.conciergeEmptyBody}</p>
            </div>
          )}
          <ol className="grid gap-5">
            {shown.map((m, i) => (
              <li key={i} className="grid gap-2">
                {m.role === "user" ? (
                  <p className="annot !text-ink-soft text-end">{m.text}</p>
                ) : (
                  <>
                    {m.error ? (
                      <p role="alert" className="err">{m.text}</p>
                    ) : (
                      <p className="text-sm text-ink">
                        {m.text || (busy ? <span className="text-mute">{t.common.conciergeThinking}</span> : null)}
                      </p>
                    )}
                    {m.cards.length > 0 && (
                      <ul className="grid gap-2 sm:grid-cols-2">
                        {m.cards.map((c) => (
                          <li key={c.ref} className="border border-line bg-surface">
                            <Link href={href(`/properties/${c.slug}`)} onClick={onClose} className="grid gap-1 p-3">
                              <span className="annot truncate !text-copper">{c.ref} · {c.location}</span>
                              <span className="text-sm font-semibold text-balance">{c.title}</span>
                              <span className="flex items-center justify-between gap-2 border-t border-line pt-1.5">
                                <span className="num text-sm font-semibold">{f.money(c.price, c.currency)}</span>
                                <span className="annot truncate">{t.common.bedsN.replace("{n}", String(c.bedrooms))} · {t.common.bathsN.replace("{n}", String(c.bathrooms))}</span>
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </li>
            ))}
          </ol>
        </div>

        <form onSubmit={onSubmit} className="border-t border-line p-4">
          <label className="label" htmlFor="concierge-input">{t.common.conciergeOpen}</label>
          <div className="flex items-end gap-2">
            <textarea
              id="concierge-input"
              ref={taRef}
              className="field !min-h-[52px] !resize-none"
              placeholder={t.common.conciergePlaceholder}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void ask(draft); } }}
              rows={1}
            />
            {busy ? (
              <button type="button" className="btn btn-sm btn-copper shrink-0" onClick={stop}>
                <Square size={14} aria-hidden /> {t.common.conciergeStop}
              </button>
            ) : (
              <button type="submit" className="btn btn-sm btn-copper shrink-0" disabled={!draft.trim()}>
                <CornerDownLeft size={14} aria-hidden /> {t.common.conciergeSend}
              </button>
            )}
          </div>
          <p className="annot mt-2">
            {trimmed ? `${t.common.conciergeTrimmed} ` : ""}
            {t.common.conciergeHint.replace("{n}", String(MAX_CARDS))}
          </p>
        </form>
      </div>
    </Modal>
  );
}