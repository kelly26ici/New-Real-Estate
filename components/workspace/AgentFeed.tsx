"use client";

import { fetchActivity, type ActivityRow } from "@/lib/api/client";
import { useAsync, useFormat } from "@/lib/hooks";
import { fmt } from "@/lib/i18n";
import type { Dict } from "@/lib/i18n";

interface Read {
  rows: ActivityRow[];
  /** Leads whose entries could not be read, by name. */
  unreadable: string[];
}

/**
 * The activity log: what happened to each lead on the board, and when, oldest first.
 *
 * It is fed by the server, not by the components that cause changes: a move that
 * reached the board but not this list would be a change nobody can audit after
 * a reload, which is the failure the server's own activity log exists to prevent.
 * Every lead on the board is read on mount and reloaded when the board changes,
 * so the log this renders matches the board beside it.
 *
 * A lead whose entries could not be read is named rather than omitted, because an
 * empty log and an unread one look identical to an operator. Only a read where
 * nothing at all could be read is reported as a failure — that is the server's
 * answer, and it is not "nothing has happened".
 */
export function AgentFeed({ t, leads, reload }: { t: Dict["workspace"]; leads: { id: string; name: string }[]; reload: number }) {
  const names = new Map(leads.map((l) => [l.id, l.name]));
  // The ids joined are the read's identity: the array is rebuilt every render, so
  // depending on it directly would re-read the log on every render.
  const key = leads.map((l) => l.id).join(",");

  const { loading, data, error } = useAsync(key, async (): Promise<Read> => {
    const ids = key ? key.split(",") : [];
    if (ids.length === 0) return { rows: [], unreadable: [] };
    const results = await Promise.all(ids.map(async (id) => ({ id, outcome: await fetchActivity(id) })));
    const rows: ActivityRow[] = [];
    const unreadable: string[] = [];
    for (const { id, outcome } of results) {
      if (outcome.ok) rows.push(...outcome.entries);
      // A refusal names the lead it belongs to, so the gap in the log is visible
      // rather than looking like a lead nothing happened to.
      else unreadable.push(names.get(id) ?? id);
    }
    if (rows.length === 0 && unreadable.length === ids.length) {
      // Every read refused. That is the server's answer, not a quiet log.
      throw new Error(unreadable.join(", "));
    }
    // The server returns each lead's entries in order; across leads, oldest first.
    rows.sort((a, b) => a.at.localeCompare(b.at));
    return { rows, unreadable };
    // `reload` is a dependency, not part of `key`: a move writes the same lead ids
    // to the same log, so the ids alone keep the read from ever being repeated.
  }, reload);

  const { date } = useFormat();

  if (loading) {
    return (
      <section aria-busy="true" className="grid gap-3 border border-line bg-surface p-5">
        <h2 className="display h-sm">{t.feed.title}</h2>
        <p className="annot text-soft">{t.feed.loading}</p>
      </section>
    );
  }

  if (error) {
    return (
      <section className="grid gap-2 border border-line bg-surface p-5">
        <p className="display h-sm">{t.feed.errorTitle}</p>
        <p className="text-soft">{t.feed.errorHint}</p>
        <p className="annot text-soft">{String(error)}</p>
      </section>
    );
  }

  const { rows, unreadable } = data ?? { rows: [], unreadable: [] };

  return (
    <section aria-labelledby="workspace-feed-title" className="grid gap-3 border border-line bg-surface p-5">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="workspace-feed-title" className="display h-sm">{t.feed.title}</h2>
        <span className="annot text-soft">{fmt(t.feed.count, { n: rows.length })}</span>
      </div>
      {unreadable.length > 0 && (
        <p role="status" className="annot border border-line bg-surface p-3 text-soft">
          {fmt(t.feed.incomplete, { names: unreadable.join(", ") })}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="annot text-soft">{t.feed.empty}</p>
      ) : (
        <ol className="grid gap-2">
          {rows.map((row) => (
            <li key={row.id} className="annot grid gap-1 border-b border-line-soft pb-2 last:border-0 last:pb-0">
              <p>{describe(row, names.get(row.lead_id) ?? row.lead_id, t)}</p>
              <time dateTime={row.at} className="numeral text-soft">{date(row.at)}</time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function describe(row: ActivityRow, leadName: string, t: Dict["workspace"]): string {
  if (row.action === "stage" && row.after) {
    const stage = t.stages[row.after as keyof typeof t.stages] ?? row.after;
    return fmt(t.feed.move, { name: leadName, stage });
  }
  return fmt(t.feed.captured, { name: leadName });
}