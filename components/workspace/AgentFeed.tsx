"use client";

import { feedStore, type FeedEntry } from "@/lib/store";
import { useFormat } from "@/lib/hooks";
import { fmt } from "@/lib/i18n";
import type { Dict } from "@/lib/i18n";

/**
 * The agent activity feed: what changed, and when, newest first.
 *
 * It is fed by the workspace store, not by the components that cause changes,
 * so every writer appends here and none can forget to. A change that reached
 * the board but not this list would be invisible to the operator after a
 * reload, which is the failure this file exists to make impossible.
 */
function line(entry: FeedEntry, w: Dict["workspace"]): string {
  if (entry.kind === "move") return fmt(w.feed.move, { name: entry.leadName ?? "", stage: w.stages[entry.stage ?? "new"] });
  return w.feed[entry.kind];
}

export function AgentFeed({ t }: { t: Dict["workspace"] }) {
  const feed = feedStore.useStore();
  const { date } = useFormat();

  return (
    <section aria-labelledby="workspace-feed-title" className="grid gap-3 border border-line bg-surface p-5">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="workspace-feed-title" className="display h-sm">{t.feed.title}</h2>
        <span className="annot text-soft">{fmt(t.feed.count, { n: feed.length })}</span>
      </div>
      {feed.length === 0 ? (
        <p className="annot text-soft">{t.feed.empty}</p>
      ) : (
        <ol className="grid gap-2">
          {feed.map((entry) => (
            <li key={entry.id} className="annot flex gap-3 border-b border-line-soft pb-2 last:border-0 last:pb-0">
              <time dateTime={entry.at} className="numeral shrink-0 text-soft">{date(entry.at)}</time>
              <span className="min-w-0">{line(entry, t)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}