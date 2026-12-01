import { useSyncExternalStore } from "react";

/**
 * Tiny localStorage-backed external store. Server snapshot is always `initial`
 * so hydration is stable; the persisted value appears right after hydration.
 */
export function createStore<T>(key: string, initial: T) {
  let cache: T = initial;
  let loaded = false;
  const listeners = new Set<() => void>();

  const read = (): T => {
    if (!loaded && typeof window !== "undefined") {
      loaded = true;
      try {
        const raw = window.localStorage.getItem(key);
        if (raw) cache = JSON.parse(raw) as T;
      } catch {
        /* storage unavailable (private mode etc.) — keep in-memory value */
      }
      window.addEventListener("storage", (e) => {
        if (e.key !== key) return;
        try { cache = e.newValue ? (JSON.parse(e.newValue) as T) : initial; } catch { cache = initial; }
        listeners.forEach((l) => l());
      });
    }
    return cache;
  };

  const subscribe = (cb: () => void) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  };

  const set = (next: T | ((prev: T) => T)) => {
    const value = typeof next === "function" ? (next as (p: T) => T)(read()) : next;
    cache = value;
    try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
    listeners.forEach((l) => l());
  };

  const useStore = (): T => useSyncExternalStore(subscribe, read, () => initial);
  return { useStore, set, get: read };
}

export interface SavedSearch { id: string; name: string; query: string; purpose?: string; createdAt: string }

export const favoritesStore = createStore<string[]>("atlas-favorites", []);
export const compareStore = createStore<string[]>("atlas-compare", []);
export const searchesStore = createStore<SavedSearch[]>("atlas-searches", []);
export const themeStore = createStore<"light" | "dark" | "system">("atlas-theme", "system");

export const STAGES = ["new", "contacted", "qualified", "offer", "closed"] as const;
export type Stage = (typeof STAGES)[number];

export interface Lead { id: string; name: string; reference: string; stage: Stage; note: string }

/** What a feed line is about. The words are chosen where the dictionary is, not here. */
export type FeedKind = "move" | "seed" | "reset";

export interface FeedEntry {
  id: string;
  at: string;
  kind: FeedKind;
  leadName?: string;
  stage?: Stage;
}

/**
 * The workspace board: one lead per row, and one feed line per state change.
 *
 * Persisted with the same `createStore` the rest of the site uses, so a reload
 * finds the board where the operator left it. Both halves are written together
 * by `moveLead` — a move that reached the board without reaching the feed would
 * be a change the operator could not account for after reloading.
 */
export const leadsStore = createStore<Lead[]>("atlas-workspace-leads", []);
export const feedStore = createStore<FeedEntry[]>("atlas-workspace-feed", []);

/**
 * One entry, newest first, describing what changed. Capped so the store stays bounded.
 *
 * The entry records what happened rather than a sentence about it: the sentence
 * is built at render time from the dictionary, so the same move reads correctly
 * in both languages and the store never has to know which one is on screen.
 */
export function record(entry: Omit<FeedEntry, "id" | "at">): void {
  feedStore.set((f) => [{ id: `f-${Date.now()}`, at: new Date().toISOString(), ...entry }, ...f].slice(0, 100));
}

/** Move a lead to another stage, and write the move to the feed. */
export function moveLead(id: string, stage: Stage): void {
  const lead = leadsStore.get().find((l) => l.id === id);
  if (!lead) throw new Error(`moveLead: no lead ${id} on the board`);
  if (lead.stage === stage) return;
  leadsStore.set((leads) => leads.map((l) => (l.id === id ? { ...l, stage } : l)));
  record({ kind: "move", leadName: lead.name, stage });
}

/**
 * Clear the board, leaving the feed alone.
 *
 * The feed is an audit log, not UI state to be cleared with the board: wiping it
 * would erase the only record that the destructive action happened, so a reset
 * cannot make the history before it disappear.
 */
export function resetWorkspace(): void {
  leadsStore.set([]);
  record({ kind: "reset" });
}

/**
 * Fill an empty board with the demo leads.
 *
 * Seeding only when the board is empty keeps it a reset action rather than a
 * duplicate-maker: an operator who has arranged their own board and clicks
 * "seed" by mistake does not get their cards doubled alongside the demo ones.
 */
const DEMO_LEADS: Lead[] = [
  { id: "l-1", name: "Amir Haddad", reference: "PROP-1042", stage: "new", note: "Asked about the courtyard villa." },
  { id: "l-2", name: "Sara Nasser", reference: "PROP-1088", stage: "new", note: "Pre-approved, wants a viewing." },
  { id: "l-3", name: "Yusuf Kaya", reference: "PROP-1120", stage: "contacted", note: "Cash buyer." },
  { id: "l-4", name: "Leila Farah", reference: "PROP-1155", stage: "qualified", note: "Relocating, 45 days." },
];

export function seedLeads(): void {
  if (leadsStore.get().length) return;
  leadsStore.set(DEMO_LEADS);
  record({ kind: "seed" });
}
