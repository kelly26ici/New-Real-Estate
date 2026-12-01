"use client";

import { useState } from "react";
import { leadsStore, moveLead, STAGES, type Stage } from "@/lib/store";
import type { Dict } from "@/lib/i18n";

/**
 * The pipeline board: one column per stage, and cards that drag between them.
 *
 * Every drop calls `moveLead`, which writes the board and appends the feed line,
 * so a card cannot change stage without the change being recorded. Keyboard
 * users get the same move through the card's select, because a drag-only board
 * silently excludes anyone who does not use a pointer.
 */
export function PipelineBoard({ t }: { t: Dict["workspace"] }) {
  const leads = leadsStore.useStore();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<Stage | null>(null);

  const drop = (stage: Stage) => {
    const lead = leads.find((l) => l.id === dragging);
    if (lead && lead.stage !== stage) moveLead(lead.id, stage);
    setDragging(null);
    setOver(null);
  };

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
      {STAGES.map((stage) => {
        const column = leads.filter((l) => l.stage === stage);
        return (
          <section
            key={stage}
            aria-labelledby={`stage-${stage}`}
            onDragOver={(e) => { e.preventDefault(); setOver(stage); }}
            onDragLeave={() => setOver((s) => (s === stage ? null : s))}
            onDrop={(e) => { e.preventDefault(); drop(stage); }}
            className={`grid content-start gap-3 border p-3 ${over === stage ? "border-copper bg-paper2" : "border-line bg-surface"}`}
          >
            <header className="flex items-baseline justify-between gap-2 border-b border-line-soft pb-2">
              <h2 id={`stage-${stage}`} className="annot !text-copper">{t.stages[stage]}</h2>
              <span className="numeral text-soft">{column.length}</span>
            </header>
            {column.length === 0 ? (
              <p className="annot text-soft">{t.board.emptyColumn}</p>
            ) : (
              column.map((lead) => (
                <article
                  key={lead.id}
                  draggable
                  onDragStart={() => setDragging(lead.id)}
                  onDragEnd={() => { setDragging(null); setOver(null); }}
                  className={`grid gap-2 border border-line bg-paper p-3 ${dragging === lead.id ? "opacity-50" : ""}`}
                >
                  <p className="display h-sm">{lead.name}</p>
                  <p className="annot text-soft">{lead.reference}</p>
                  {lead.note && <p className="annot">{lead.note}</p>}
                  <label className="annot grid gap-1 text-soft">
                    <span className="sr-only">{t.board.moveTo}</span>
                    <select
                      value={lead.stage}
                      onChange={(e) => {
                        const next = e.target.value as Stage;
                        if (next !== lead.stage) moveLead(lead.id, next);
                      }}
                      className="annot border border-line bg-surface px-2 py-1"
                    >
                      {STAGES.map((s) => <option key={s} value={s}>{t.stages[s]}</option>)}
                    </select>
                  </label>
                </article>
              ))
            )}
          </section>
        );
      })}
    </div>
  );
}