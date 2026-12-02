"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchPipeline, moveStage, type LeadPipeline, type LeadRow, type LeadStage } from "@/lib/api/client";
import type { Dict } from "@/lib/i18n";

type Board =
  | { view: "loading" }
  /** The pipeline arrived and is on screen. A later failure keeps it: an operator mid-drag must not lose the board. */
  | { view: "board"; pipeline: LeadPipeline }
  /** Nothing is on screen. Either the session is gone or the server refused; the two are never shown as one. */
  | { view: "signedOut" }
  | { view: "error"; message: string };

/**
 * The pipeline board: one column per stage, and cards that drag between them.
 *
 * Every move is a POST to `/api/leads/:id/stage`, and the board is re-read from
 * the server behind it, so a card cannot change stage in the browser without
 * the store agreeing. Keyboard users get the same move through the card's
 * select, because a drag-only board silently excludes anyone who does not use
 * a pointer.
 *
 * A lead carries a person's contact details, so an anonymous request is answered
 * with the server's refusal and rendered as one — never as an empty board, which
 * would read as a pipeline nobody has worked.
 */
export function PipelineBoard({ t, onLeads, onMove, onReload, reload }: {
  t: Dict["workspace"];
  /** The leads now on the board, in stage order, for the activity log beside it to read. */
  onLeads: (leads: LeadRow[]) => void;
  /** A move landed, so anything reading the pipeline should re-read it. */
  onMove: () => void;
  /** The board's own re-read completed, so a manual refresh can finish. */
  onReload: () => void;
  /** Bump this to re-read the board from the server. */
  reload: number;
}) {
  const [board, setBoard] = useState<Board>({ view: "loading" });
  const [dragging, setDragging] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);

  const load = useCallback(() => {
    // No setState before the fetch: the first read is already `loading` from the
    // initial state, and a re-read after a move must keep the board on screen
    // while the server answers, rather than blanking a working board.
    fetchPipeline().then((result) => {
      if (result.ok) {
        setBoard({ view: "board", pipeline: result.pipeline });
        const flat = result.pipeline.stages
          .flatMap((stage) => result.pipeline.columns[stage] ?? [])
          .sort((a, b) => a.created_at.localeCompare(b.created_at));
        onLeads(flat);
        onReload();
        return;
      }
      // 401 is the session's answer, not a failure to hide: the credential was
      // examined and it is not a session.
      if (result.status === 401) {
        setBoard({ view: "signedOut" });
        return;
      }
      setBoard({ view: "error", message: result.error });
    });
  }, [onLeads, onReload]);

  useEffect(load, [load, reload]);

  const move = (lead: LeadRow, to: LeadStage) => {
    setMoving(lead.id);
    setMoveError(null);
    moveStage(lead.id, to).then((result) => {
      setMoving(null);
      if (result.ok) {
        onMove();
        load();
        return;
      }
      // The move did not land. Show what the server said; the board keeps showing
      // the stage the lead is actually in.
      setMoveError(result.error);
    });
  };

  if (board.view === "loading") {
    return (
      <section aria-busy="true" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <p className="annot text-soft">{t.board.loading}</p>
      </section>
    );
  }

  if (board.view === "signedOut") {
    return (
      <section className="grid gap-2 border border-line bg-surface p-5">
        <p className="display h-sm">{t.board.signedOutTitle}</p>
        <p className="text-soft">{t.board.signedOutHint}</p>
      </section>
    );
  }

  if (board.view === "error") {
    return (
      <section className="grid gap-2 border border-line bg-surface p-5">
        <p className="display h-sm">{t.board.errorTitle}</p>
        <p className="text-soft">{t.board.errorHint}</p>
        <p className="annot text-soft">{board.message}</p>
      </section>
    );
  }

  const { pipeline } = board;
  const leads = pipeline.stages.flatMap((stage) => pipeline.columns[stage] ?? []);

  return (
    <div className="grid gap-3" aria-busy={moving !== null}>
      {moveError && (
        <p role="status" className="annot border border-line bg-surface p-3 text-soft">
          {moveError}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {pipeline.stages.map((stage) => (
          <Column
            key={stage}
            stage={stage}
            leads={leads.filter((l) => l.stage === stage)}
            stages={pipeline.stages}
            t={t}
            dragging={dragging}
            moving={moving}
            onDragStart={setDragging}
            onDragEnd={() => setDragging(null)}
            onMove={move}
          />
        ))}
      </div>
    </div>
  );
}

function Column({
  stage, leads, stages, t, dragging, moving, onDragStart, onDragEnd, onMove,
}: {
  stage: LeadStage;
  leads: LeadRow[];
  /** The stage list as the server sent it, so the select offers exactly the columns the board renders. */
  stages: LeadStage[];
  t: Dict["workspace"];
  dragging: string | null;
  moving: string | null;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
  onMove: (lead: LeadRow, to: LeadStage) => void;
}) {
  const [over, setOver] = useState(false);

  return (
    <section
      aria-labelledby={`stage-${stage}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const lead = leads.find((l) => l.id === dragging);
        if (lead && lead.stage !== stage) onMove(lead, stage);
      }}
      className={`grid content-start gap-3 border p-3 ${over ? "border-copper bg-paper2" : "border-line bg-surface"}`}
    >
      <header className="flex items-baseline justify-between gap-2 border-b border-line-soft pb-2">
        <h2 id={`stage-${stage}`} className="annot !text-copper">{t.stages[stage]}</h2>
        <span className="numeral text-soft">{leads.length}</span>
      </header>
      {leads.length === 0 ? (
        <p className="annot text-soft">{t.board.emptyColumn}</p>
      ) : (
        leads.map((lead) => (
          <Card
            key={lead.id}
            lead={lead}
            stages={stages}
            t={t}
            moving={moving === lead.id}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onMove={onMove}
          />
        ))
      )}
    </section>
  );
}

function Card({
  lead, stages, t, moving, onDragStart, onDragEnd, onMove,
}: {
  lead: LeadRow;
  stages: LeadStage[];
  t: Dict["workspace"];
  moving: boolean;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
  onMove: (lead: LeadRow, to: LeadStage) => void;
}) {
  return (
    <article
      draggable
      onDragStart={() => onDragStart(lead.id)}
      onDragEnd={onDragEnd}
      className={`grid gap-2 border border-line bg-paper p-3 ${moving ? "opacity-60" : ""}`}
    >
      <p className="display h-sm">{lead.name}</p>
      <p className="annot text-soft">{lead.reference}</p>
      {lead.note && <p className="annot">{lead.note}</p>}
      <label className="annot grid gap-1 text-soft">
        <span className="sr-only">{t.board.moveTo}</span>
        <select
          value={lead.stage}
          onChange={(e) => {
            const next = e.target.value as LeadStage;
            if (next !== lead.stage) onMove(lead, next);
          }}
          className="annot border border-line bg-surface px-2 py-1"
        >
          {stages.map((s) => <option key={s} value={s}>{t.stages[s]}</option>)}
        </select>
      </label>
    </article>
  );
}