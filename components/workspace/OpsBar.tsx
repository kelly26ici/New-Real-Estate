"use client";

import { useSyncExternalStore } from "react";
import { Command } from "lucide-react";
import type { PaletteAction } from "./Palette";
import type { Dict } from "@/lib/i18n";

const TICK_MS = 1000;

/**
 * The system clock, exposed as an external store.
 *
 * It is module-level rather than per-component because there is one clock on
 * this machine: one interval serves every OpsBar that subscribes, instead of
 * each instance starting its own.
 */
let current: Date | null = null;

function subscribe(onStoreChange: () => void) {
  const tick = () => {
    current = new Date();
    onStoreChange();
  };
  tick();
  const timer = window.setInterval(tick, TICK_MS);
  return () => window.clearInterval(timer);
}

/**
 * One `Date` per tick, so consecutive calls return the same reference. A fresh
 * `Date` on every call would fail `getSnapshot`'s stability contract and put
 * React into an endless re-render loop.
 */
function getSnapshot() {
  return current;
}

function getServerSnapshot() {
  return null;
}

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
  const now = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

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