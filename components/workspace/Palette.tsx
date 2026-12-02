"use client";

import { useEffect, useRef } from "react";
import type { Dict } from "@/lib/i18n";

export interface PaletteAction {
  id: string;
  label: string;
  run: () => void;
}

/**
 * The console palette: `Cmd/Ctrl+K`.
 *
 * It holds no capability of its own. Every action it offers is one the toolbar
 * also performs, and every toolbar action appears here — a palette-only action
 * would be a path a mouse user cannot take, and a missing one would be a
 * capability the keyboard cannot reach.
 */
export function Palette({ open, onClose, t, actions }: {
  open: boolean;
  onClose: () => void;
  t: Dict["workspace"];
  actions: PaletteAction[];
}) {
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (open) listRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[130] grid justify-items-start gap-2 bg-[var(--scrim)] p-4 pt-[12vh]" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.palette.label}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg border border-line bg-paper shadow-[var(--shadow)]"
      >
        <ul ref={listRef} className="grid">
          {actions.map((action, i) => (
            <li key={action.id}>
              <button
                type="button"
                onClick={() => { action.run(); onClose(); }}
                className="annot flex w-full items-center justify-between gap-4 border-b border-line-soft px-4 py-3 text-start last:border-0 hover:bg-paper2"
              >
                <span>{action.label}</span>
                <kbd className="numeral shrink-0 border border-line px-1.5 text-soft">{i + 1}</kbd>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * Actions offered by the workspace toolbar. Both drives — button and palette — call these.
 *
 * An action exists only if the server has an endpoint that performs it: "seed the
 * board" and "reset the board" would write a store the board no longer reads, so
 * they would report a change that did not happen.
 */
export function useWorkspaceActions(t: Dict["workspace"], onDone: () => void, reload: () => void): PaletteAction[] {
  return [
    { id: "refresh", label: t.actions.refresh, run: reload },
  ];
}