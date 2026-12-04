"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { dirOf, href as hrefFor, type Locale } from "@/lib/i18n/config";
import type { Dict } from "@/lib/i18n";
import { ExtraDictContext } from "./DictScope";
import { compareStore, favoritesStore, searchesStore, themeStore, PersistedWriteError, type SavedSearch } from "@/lib/store";

type ThemePref = "light" | "dark" | "system";

interface AppCtx {
  lang: Locale;
  dir: "ltr" | "rtl";
  t: Dict;
  /** Locale-prefixed internal path. */
  href: (path?: string) => string;
  themePref: ThemePref;
  theme: "light" | "dark";
  setTheme: (t: "light" | "dark", origin?: { x: number; y: number }) => void;
  favorites: string[];
  isFavorite: (id: string) => boolean;
  toggleFavorite: (id: string) => void;
  compare: string[];
  inCompare: (id: string) => boolean;
  toggleCompare: (id: string) => void;
  clearCompare: () => void;
  searches: SavedSearch[];
  saveSearch: (name: string, query: string, purpose?: string) => void;
  deleteSearch: (id: string) => void;
  toast: (msg: string) => void;
}

const Ctx = createContext<AppCtx | null>(null);

const subscribeDark = (cb: () => void) => {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

export function AppProvider({ lang, dict, children }: { lang: Locale; dict: Dict; children: ReactNode }) {
  const themePref = themeStore.useStore();
  const systemDark = useSyncExternalStore(subscribeDark, () => window.matchMedia("(prefers-color-scheme: dark)").matches, () => false);
  const theme: "light" | "dark" = themePref === "system" ? (systemDark ? "dark" : "light") : themePref;

  const favorites = favoritesStore.useStore();
  const compare = compareStore.useStore();
  const searches = searchesStore.useStore();
  const [toastMsg, setToastMsg] = useState<{ id: number; msg: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Reflect the resolved theme on <html>. The inline script in the layout sets the first paint.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    // assistant-ui's elements use Tailwind `dark:` variants, which read a class, not an attribute.
    root.classList.toggle("dark", theme === "dark");
  }, [theme]);

  const toast = useCallback((msg: string) => {
    setToastMsg({ id: Date.now(), msg });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToastMsg(null), 2600);
  }, []);

  /**
   * Write to one of the persisted stores, and say so when the write does not land.
   *
   * Every write goes through here because every write has the same failure and the
   * same consequence: storage refuses it, the value is not kept, and the visitor
   * must not be shown a success. A non-storage error is a bug and is re-thrown —
   * this callback reports one specific, expected refusal, not every failure.
   */
  const persist = useCallback((write: () => void) => {
    try {
      write();
    } catch (cause) {
      if (!(cause instanceof PersistedWriteError)) throw cause;
      toast(dict.saved.notPersisted);
    }
  }, [toast, dict]);

  const setTheme = useCallback((next: "light" | "dark", origin?: { x: number; y: number }) => {
    const root = document.documentElement;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduce) {
      // "Nightfall": a controlled lighting transition — colours ease over ~0.9s while a warm light sweeps from the toggle.
      root.classList.add("theme-fade");
      const veil = document.createElement("div");
      veil.className = "nightfall";
      if (origin) {
        veil.style.setProperty("--nx", `${(origin.x / window.innerWidth) * 100}%`);
        veil.style.setProperty("--ny", `${(origin.y / window.innerHeight) * 100}%`);
      }
      veil.setAttribute("aria-hidden", "true");
      if (next === "dark") document.body.appendChild(veil);
      window.setTimeout(() => { root.classList.remove("theme-fade"); veil.remove(); }, 1150);
    }
    try {
      themeStore.set(next);
    } catch (cause) {
      if (!(cause instanceof PersistedWriteError)) throw cause;
      toast(dict.saved.notPersisted);
    }
  }, [toast, dict]);

  const toggleFavorite = useCallback((id: string) => {
    const has = favoritesStore.get().includes(id);
    persist(() => favoritesStore.set((f) => (has ? f.filter((x) => x !== id) : [...f, id])));
    // After a refused write the store still holds the previous value, so this
    // reads it rather than reporting an add or a removal that never happened.
    if (favoritesStore.get().includes(id) === has) return;
    toast(has ? dict.common.save + " ✕" : dict.common.saved + " ✓");
  }, [persist, toast, dict]);

  const toggleCompare = useCallback((id: string) => {
    const cur = compareStore.get();
    if (cur.includes(id)) {
      persist(() => compareStore.set(cur.filter((x) => x !== id)));
      return;
    }
    if (cur.length >= 3) {
      toast(dict.compare.limit);
      return;
    }
    persist(() => compareStore.set([...cur, id]));
  }, [persist, toast, dict]);

  const value = useMemo<AppCtx>(() => ({
    lang, dir: dirOf(lang), t: dict,
    href: (p = "/") => hrefFor(lang, p),
    themePref, theme, setTheme,
    favorites, isFavorite: (id) => favorites.includes(id), toggleFavorite,
    compare, inCompare: (id) => compare.includes(id), toggleCompare,
    clearCompare: () => persist(() => compareStore.set([])),
    searches,
    saveSearch: (name, query, purpose) =>
      persist(() => searchesStore.set((s) => [{ id: `s-${Date.now()}`, name, query, purpose, createdAt: new Date().toISOString() }, ...s])),
    deleteSearch: (id) => persist(() => searchesStore.set((s) => s.filter((x) => x.id !== id))),
    toast,
  }), [lang, dict, themePref, theme, setTheme, favorites, toggleFavorite, compare, toggleCompare, searches, toast, persist]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 bottom-20 z-[120] flex justify-center px-4 md:bottom-8">
        {toastMsg && (
          <div key={toastMsg.id} className="annot !text-paper bg-ink px-4 py-3 shadow-lg" style={{ color: "var(--paper)" }}>
            {toastMsg.msg}
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  const extra = useContext(ExtraDictContext);
  const merged = useMemo(() => (c && extra ? { ...c, t: { ...c.t, ...extra } as Dict } : c), [c, extra]);
  if (!merged) throw new Error("useApp must be used inside <AppProvider>");
  return merged;
}
export const useT = () => useApp().t;
