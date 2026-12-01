"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/ui/SectionHead";
import { AgentFeed } from "./AgentFeed";
import { OpsBar } from "./OpsBar";
import { Palette, useWorkspaceActions, type PaletteAction } from "./Palette";
import { PipelineBoard } from "./PipelineBoard";
import { useApp } from "@/components/providers/AppProvider";
import type { Dict } from "@/lib/i18n";

/**
 * The operator console: an acquisitions workspace, not a forms page.
 *
 * The ops bar, the board and the palette all drive the same workspace store, so
 * a drag, the stage select and a palette action leave one indistinguishable
 * record. `Cmd/Ctrl+K` is registered here rather than inside the palette so the
 * shortcut and the toolbar button share exactly one open path.
 */
export function WorkspaceView() {
  const { t } = useApp();
  const w = t.workspace;
  const [open, setOpen] = useState(false);

  const actions: PaletteAction[] = useWorkspaceActions(w, () => setOpen(false));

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
          <PipelineBoard t={w} />
          <AgentFeed t={w} />
        </div>
      </div>
    </>
  );
}