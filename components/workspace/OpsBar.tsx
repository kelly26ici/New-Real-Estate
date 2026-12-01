"use client";

import { useEffect, useState } from "react";
import { Command } from "lucide-react";
import type { PaletteAction } from "./Palette";
import type { Dict } from "@/lib/i18n";

/**
 * The ops bar: a clock that ticks, a button per console action, and the
 * keyboard trigger for the palette.
 *
 * The action buttons and the palette render the same list, which is what keeps
 * the checkpoint's promise true: nothing the palette can do is unreachable by
 * mouse, and nothing a button does is unreachable by keyboard.
 */
export function OpsBar({ t, actions, onOpenPalette }: {
  t: Dict["workspace"];
  actions: PaletteAction[];
  onOpenPalette: () => void;
}) {
  const [now, setNow] = useState<Date | null>(null);

  // Client-only: a timestamp rendered during the render pass would make the
  // server and client HTML differ. It starts null and fills in after mount.
  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border border-line bg-surface px-4 py-3">
      <p className="numeral text-soft">{now ? now.toLocaleTimeString() : "—"}</p>
      <div className="flex flex-wrap items-center gap-2">
        {actions.map((action) => (
          <button key={action.id} type="button" className="btn btn-sm" onClick={action.run}>{action.label}</button>
        ))}
        <button type="button" className="btn btn-sm btn-primary" onClick={onOpenPalette}>
          <Command size={14} />
          {t.ops.paletteButton}
          <kbd className="ml-2 border border-line px-1.5">⌘K</kbd>
        </button>
      </div>
    </div>
  );
}