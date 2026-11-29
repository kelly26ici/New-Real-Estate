"use client";

import { useEffect, useRef } from "react";
import { Sparkles, X, Compass, ExternalLink } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useApp } from "@/components/providers/AppProvider";
import { routeLabel } from "./useConciergeContext";
import { ConciergeThread } from "./ConciergeThread";

interface ConciergeSidebarProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Persistent, context-aware Atlas AI Concierge sidebar powered by assistant-ui.
 *
 * assistant-ui manages the chat state, streaming, message branching, and tool
 * execution, while this component provides the responsive Atlas-styled frame:
 * - Desktop: docking slide-in architectural panel (`w-[460px]`) with border-s separator.
 * - Mobile: full-width slide-over with accessible scrim and focus containment.
 * - Respects Atlas typography (.display, .annot, .num) and color tokens (--surface, --paper, --copper).
 */
export function ConciergeSidebar({ open, onClose }: ConciergeSidebarProps) {
  const { t, href } = useApp();
  const pathname = usePathname();
  const panelRef = useRef<HTMLDivElement>(null);

  // Close on Escape key press
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Derive active context cue from route. The route table is shared with the
  // context the answerer reads, so the chip and the answer describe the same
  // page the same way.
  const contextLabel = routeLabel(pathname, t);

  return (
    <>
      {/* Scrim backdrop on mobile or when expanded */}
      <div
        className={`fixed inset-0 z-40 bg-[var(--scrim)] backdrop-blur-sm transition-opacity duration-300 lg:hidden ${
          open ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Persistent / Slide-in Sidebar Panel.

          The panel is closed by being pushed off-canvas, not by unmounting —
          the thread above it must survive (see the note at the bottom of this
          component). `pointer-events-none` stops the pointer, but leaves the
          links, the close button and the composer in the tab order, and a
          subtree that is announced as hidden while still focusable is exactly
          the `aria-hidden-focus` violation WCAG 4.1.2 describes. `inert`
          removes the whole subtree from the tab order, blocks pointer events
          and hides it from assistive tech, so the hidden panel stops being
          reachable without being torn down. */}
      <aside
        ref={panelRef}
        role="complementary"
        aria-label={t.common.concierge}
        aria-hidden={!open}
        inert={!open}
        className={`fixed inset-y-0 end-0 z-50 flex h-full w-full flex-col border-s border-line bg-surface shadow-2xl transition-transform duration-300 ease-out safe-b sm:w-[440px] md:w-[460px] ${
          open
            ? "translate-x-0 pointer-events-auto"
            : "translate-x-full rtl:-translate-x-full pointer-events-none"
        }`}
      >
        {/* Sidebar Header in Atlas typography */}
        <header className="flex h-[var(--header-h)] items-center justify-between border-b border-line bg-paper px-4 safe-t">
          <div className="flex items-center gap-2.5">
            <span className="annot flex items-center gap-1.5 !text-copper font-semibold">
              <Sparkles size={15} aria-hidden="true" />
              <span>{t.common.concierge}</span>
            </span>

            {contextLabel && (
              <span className="annot border border-line bg-surface px-2 py-0.5 text-xs text-soft">
                {contextLabel}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <Link
              href={href("/properties")}
              onClick={onClose}
              className="icon-btn icon-btn-sm"
              title={t.common.viewAll}
              aria-label={t.common.viewAll}
            >
              <Compass size={15} aria-hidden="true" />
            </Link>

            <button
              type="button"
              onClick={onClose}
              className="icon-btn icon-btn-sm"
              aria-label={t.common.close}
              title={t.common.close}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Sub-bar with catalogue scope indicator */}
        <div className="flex items-center justify-between border-b border-line/60 bg-paper/50 px-4 py-2 text-xs">
          <span className="annot text-mute">
            {t.common.conciergeDemo}
          </span>
          <Link
            href={href("/properties")}
            onClick={onClose}
            className="group flex items-center gap-1 text-soft hover:text-copper transition-colors"
          >
            <span>{t.common.viewAll}</span>
            <ExternalLink size={11} className="transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>

        {/* The chat thread. Its runtime is mounted once above, in
            `app/[lang]/layout.tsx`: the panel is opened and closed, the thread
            is not. Keeping the provider here would rebuild the thread on every
            close, losing the conversation the visitor just had. */}
        <div className="min-h-0 flex-1">
          <ConciergeThread />
        </div>
      </aside>
    </>
  );
}
