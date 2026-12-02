"use client";

import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/ui/SectionHead";
import { AgentFeed } from "./AgentFeed";
import { OpsBar } from "./OpsBar";
import { Palette, useWorkspaceActions, type PaletteAction } from "./Palette";
import { PipelineBoard } from "./PipelineBoard";
import { useApp } from "@/components/providers/AppProvider";
import type { LeadRow } from "@/lib/api/client";

/**
 * The operator console: an acquisitions workspace, not a forms page.
 *
 * The board and the activity log both read the same server, so a move an operator
 * makes is visible in both places on the next read — there is no second store to
 * get out of step. `Cmd/Ctrl+K` is registered here rather than inside the palette
 * so the shortcut and the toolbar button share exactly one open path.
 */
export function WorkspaceView() {
  const { t } = useApp();
  const w = t.workspace;
  const [open, setOpen] = useState(false);
  /** Which leads are on the board, so the activity log reads the same set. */
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [refresh, setRefresh] = useState(0);

  const reload = useCallback(() => setRefresh((n) => n + 1), []);
  const actions: PaletteAction[] = useWorkspaceActions(w, () => setOpen(false), reload);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <PageHeader eyebrow={w.eyebrow} title={w.title} intro={w.intro} />
      <div className="wrap grid gap-6 pb-20">
        <OpsBar t={w} actions={actions} onOpenPalette={() => setOpen(true)} />
        <Palette open={open} onClose={() => setOpen(false)} t={w} actions={actions} />
        <div className="grid gap-3 xl:grid-cols-[1fr_20rem] xl:items-start">
          <PipelineBoard t={w} onLeads={setLeads} onMove={reload} onReload={reload} reload={refresh} />
          <AgentFeed t={w} leads={leads} reload={refresh} />
        </div>
      </div>
    </>
  );
}