"use client";

import {
  useAssistantDataUI,
  type DataMessagePartComponent,
  type ToolCallMessagePartComponent,
} from "@assistant-ui/react";
import { SlidersHorizontal, Sparkles } from "lucide-react";
import Link from "next/link";
import { useApp } from "@/components/providers/AppProvider";
import { Thread } from "./elements/thread.aui";
import type { ConciergeCard } from "@/lib/api/concierge";
import { ConciergeCards } from "./ConciergeCards";

/**
 * The concierge chat surface, built on assistant-ui's `Thread` element.
 *
 * The element owns the behaviour — scroll anchoring, the empty state, part
 * grouping, the composer and its Send/Stop switching, streaming — and this file
 * owns three things the element delegates: the Atlas welcome copy, the card
 * renderer and the filter link.
 *
 * Two slots and one hook are all that is needed, because of how the element
 * dispatches message parts:
 *
 * - **`ToolFallback`** carries the cards. The adapter emits `atlas_cards` as a
 *   tool-call part with no matching renderer registered by name, so the element
 *   falls through to `ToolFallback`. It is not dead code here: it is the only
 *   channel that receives this part.
 * - **`useAssistantDataUI`** carries the filters, and must be mounted inside
 *   the runtime provider but *outside* this component, because
 *   `MessagePrimitive.Content`'s local `data.by_name` map is unreachable
 *   through `Thread`: the element's `AssistantMessage` resolves a data part
 *   through `part.dataRendererUI`, which only a runtime-level registration
 *   populates. See `ConciergeDataRenderers` in this file.
 * - **`Welcome`** supplies the Atlas empty-state copy.
 *
 * Deliberately absent: dictation, attachments and the voice composer. None is
 * configured on this runtime, and the element already hides the dictation
 * button behind `s.thread.capabilities.dictation`, so advertising them would
 * render controls that do nothing — a failure disguised as a feature.
 */

/** The data-part name the adapter emits the understood filters under. Kept
 * beside the adapter's own constant deliberately: the two must agree, and the
 * type system cannot prove that across the module boundary. */
const FILTERS_DATA = "atlas_filters";

function useConciergeCopy() {
  const { t } = useApp();
  return {
    title: t.common.concierge,
    empty: t.common.conciergeEmptyTitle,
    emptyBody: t.common.conciergeEmptyBody,
    applyFilters: t.common.conciergeApplyFilters,
  };
}

/**
 * Registers the runtime-level renderer for `atlas_filters`.
 *
 * Mounted once beside `ConciergePageContext` in `app/[lang]/layout.tsx`: inside
 * `ConciergeRuntime` so `useAui()` resolves, outside the sidebar so closing and
 * reopening the panel does not unregister it.
 *
 * The renderer is a module-level constant rather than an inline arrow because
 * `setDataUI`'s cleanup removes the previous render by identity — an inline
 * function would re-register on every parent render.
 */
export function ConciergeDataRenderers() {
  useAssistantDataUI({ name: FILTERS_DATA, render: ConciergeFiltersRender });
  return null;
}

/**
 * The cards. A `ToolCallMessagePartComponent` because the adapter carries the
 * card array as the part's `result` — the one channel that reaches a rendered
 * part, since the adapter generator's return type is `void`.
 *
 * `ConciergeCards` renders nothing for an empty array, so an empty result is
 * either a turn with no matches or a stream that broke its contract, and both
 * collapse to the same honest output: no card block.
 */
const ConciergeCardsRender: ToolCallMessagePartComponent = (props) => {
  const items = Array.isArray(props.result) ? props.result : [];
  if (items.length === 0) return null;
  return <ConciergeCards cards={items as readonly ConciergeCard[]} />;
};

/**
 * `apply_filters`: the understood filters, as a link that applies them.
 *
 * A link rather than a button that calls the router, because the listings page
 * already reads its whole filter state from the URL — `ListingsExperience` does
 * `router.replace` on every change, and `parseQuery` is what it reads. So the
 * query string the concierge serialised with `serializeQuery` is the same
 * vocabulary that page consumes, and following the link is the one honest way
 * to apply it: no client-side re-derivation, no second writer of that format.
 *
 * The adapter emits this part only when the turn mapped to a non-empty query,
 * so a missing query here is a stream that broke its contract, not a turn that
 * matched nothing.
 */
const ConciergeFiltersRender: DataMessagePartComponent<{ query?: string }> = (
  props,
) => {
  const { href } = useApp();
  const c = useConciergeCopy();
  const query = props.data?.query;
  if (!query) return null;

  return (
    <Link
      href={href(`/properties?${query}`)}
      className="btn btn-sm btn-copper gap-1.5"
      title={c.applyFilters}
    >
      <SlidersHorizontal size={13} aria-hidden="true" />
      {c.applyFilters}
    </Link>
  );
};

/** The Atlas welcome card. The element's own `ThreadWelcome` is hardcoded
 * English, so the slot is the supported override point for localised copy. */
function ConciergeWelcome() {
  const c = useConciergeCopy();

  return (
    <div className="mb-6 flex flex-col px-2">
      <span className="annot !text-copper mb-3 flex items-center gap-1.5 font-semibold">
        <Sparkles size={14} aria-hidden="true" /> {c.title}
      </span>
      <p className="display h-sm mb-2">{c.empty}</p>
      <p className="mx-auto max-w-[38ch] text-sm text-mute">{c.emptyBody}</p>
    </div>
  );
}

export function ConciergeThread() {
  return (
    <Thread
      components={{
        ToolFallback: ConciergeCardsRender,
        Welcome: ConciergeWelcome,
      }}
    />
  );
}