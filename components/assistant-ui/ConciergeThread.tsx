"use client";

import {
  ActionBarPrimitive,
  BranchPickerPrimitive,
  ComposerPrimitive,
  MessagePartPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
} from "@assistant-ui/react";
import { ArrowDown, Check, Copy, RefreshCw, SlidersHorizontal, Sparkles, Square } from "lucide-react";
import Link from "next/link";
import { useApp } from "@/components/providers/AppProvider";
import type { DataMessagePartProps, ToolCallMessagePartProps } from "@assistant-ui/react";
import type { ConciergeCard } from "@/lib/api/concierge";
import { ConciergeCards } from "./ConciergeCards";

/**
 * The concierge chat surface in Atlas dress.
 *
 * assistant-ui owns the behaviour — threading, branching, editing, streaming,
 * regeneration, cancellation — and this file owns nothing but presentation.
 * Every control is an Atlas class already declared in `app/globals.css`
 * (`.btn`, `.chip`, `.field`, `.icon-btn`, `.annot`, `.display`, `.rule`), so the
 * chat reads as part of the same building as the rest of the site rather than
 * as a widget dropped into it. No token, colour, radius or type ramp is
 * introduced here; this file restyles nothing in Atlas.
 *
 * What is deliberately absent, and why:
 *
 * - **No `ToolFallback`.** The concierge adapter emits exactly one tool-call
 *   part, `atlas_cards`, which has a renderer under `components.tools.by_name`.
 *   A fallback exists only for tools with no renderer, so it would be dead
 *   code whose sole purpose is to appear when something has already broken.
 * - **No dictation, attachments, model selector, voice or suggestions.** None
 *   is configured on this runtime. Rendering their controls would advertise
 *   capabilities that do nothing, which is a failure disguised as a feature.
 * - **No skeleton for a loading thread.** `LocalRuntime` has one thread and no
 *   external history to fetch.
 */

/** The tool names the concierge adapter emits. Kept beside the adapter's own
 * constants deliberately: the two must agree, and the type system cannot prove
 * that across the module boundary. */
const CARDS_TOOL = "atlas_cards";

/** The data-part name the adapter emits the understood filters under. */
const FILTERS_DATA = "atlas_filters";

/** Atlas's `useT` is a convenience over `useApp().t`; the component tree here
 * is inside `<AppProvider>`, so the plain hook is the direct read. */
function useConciergeCopy() {
  const { t } = useApp();
  return {
    title: t.common.concierge,
    ask: t.common.conciergeOpen,
    placeholder: t.common.conciergePlaceholder,
    send: t.common.conciergeSend,
    stop: t.common.conciergeStop,
    you: t.common.concierge,
    empty: t.common.conciergeEmptyTitle,
    emptyBody: t.common.conciergeEmptyBody,
    copy: t.common.copyLink,
    retry: t.common.retry,
    previous: t.common.prev,
    next: t.common.next,
    applyFilters: t.common.conciergeApplyFilters,
  };
}

export function ConciergeThread() {
  const c = useConciergeCopy();

  return (
    <ThreadPrimitive.Root className="flex h-full min-h-0 flex-col bg-surface text-ink">
      <ThreadPrimitive.Viewport className="min-h-0 flex-1 overflow-y-auto px-4 pt-4">
        <ThreadPrimitive.Empty>
          <div className="grid gap-3 px-2 py-12 text-center">
            <span className="display h-sm">{c.empty}</span>
            <p className="mx-auto max-w-[38ch] text-sm text-mute">{c.emptyBody}</p>
          </div>
        </ThreadPrimitive.Empty>

        <ThreadPrimitive.Messages
          components={{
            AssistantMessage: AssistantMessage,
            UserMessage: UserMessage,
          }}
        />
      </ThreadPrimitive.Viewport>

      <ThreadPrimitive.ViewportFooter className="border-t border-line bg-surface px-4 py-3 safe-b">
        <Composer />
      </ThreadPrimitive.ViewportFooter>
    </ThreadPrimitive.Root>
  );
}

function AssistantMessage() {
  const c = useConciergeCopy();

  return (
    <MessagePrimitive.Root className="group/msg mb-6 flex flex-col gap-1.5">
      <span className="annot !text-copper">
        <Sparkles size={13} aria-hidden="true" className="inline align-[-2px]" /> {c.title}
      </span>
      <MessagePrimitive.Content
        components={{
          Text: ConciergeText,
          tools: {
            by_name: { [CARDS_TOOL]: ConciergeCardList },
          },
          data: {
            by_name: { [FILTERS_DATA]: ConciergeFilters },
          },
        }}
      />
      <AssistantActionBar />
    </MessagePrimitive.Root>
  );
}

function UserMessage() {
  const c = useConciergeCopy();

  return (
    <MessagePrimitive.Root className="mb-6 flex flex-col items-end gap-1.5">
      <span className="annot">{c.you}</span>
      {/* No tools slot: a user turn never carries a tool-call part, so there is
          nothing to dispatch and the default no-op map is the honest one. */}
      <div className="max-w-[85%] border border-line bg-paper px-3.5 py-2.5 text-[0.95rem] leading-relaxed">
        <MessagePrimitive.Content />
      </div>
    </MessagePrimitive.Root>
  );
}

/** Prose. The concierge answer is one text part, so the part primitive renders
 * it directly; `smooth` is left at its default because the adapter yields
 * cumulative text and the runtime already settles it.
 *
 * The type size and leading live here rather than on `MessagePrimitive.Content`
 * because that primitive accepts no `className` — it takes `components`, the
 * empty-part flag and children, nothing else. The prose is the text that carries
 * this scale anyway; the cards set their own sizes on every element. */
function ConciergeText() {
  return (
    <MessagePartPrimitive.Text
      component="p"
      className="m-0 text-[0.95rem] leading-relaxed"
      style={{ whiteSpace: "pre-line" }}
    />
  );
}

/**
 * The cards. A `ToolCallMessagePartComponent` because the adapter carries the
 * card array as the part's `result` — the one channel that reaches a rendered
 * part, since the adapter generator's return type is `void`.
 */
function ConciergeCardList(props: ToolCallMessagePartProps<Record<string, never>, readonly unknown[]>) {
  const items = Array.isArray(props.result) ? props.result : [];
  if (items.length === 0) return null;
  return <ConciergeCards cards={items as ConciergeCard[]} />;
}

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
 * so an empty body here is a stream that broke its contract, not a turn that
 * matched nothing.
 */
function ConciergeFilters(props: DataMessagePartProps<{ query?: string }>) {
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
}

function AssistantActionBar() {
  const c = useConciergeCopy();

  return (
    <div className="flex items-center gap-1 opacity-0 transition-opacity duration-200 focus-within:opacity-100 group-hover/msg:opacity-100">
      <ActionBarPrimitive.Copy className="icon-btn icon-btn-sm" title={c.copy} aria-label={c.copy}>
        <Copy size={14} aria-hidden="true" />
      </ActionBarPrimitive.Copy>
      <ActionBarPrimitive.Reload className="icon-btn icon-btn-sm" title={c.retry} aria-label={c.retry}>
        <RefreshCw size={14} aria-hidden="true" />
      </ActionBarPrimitive.Reload>
      <BranchPicker />
    </div>
  );
}

/** Branch navigation. Wrapped in `BranchPickerPrimitive.Root` with `hideWhenSingleBranch`
 * so it renders nothing extra when the answer has only one branch. */
function BranchPicker() {
  const c = useConciergeCopy();

  return (
    <BranchPickerPrimitive.Root
      hideWhenSingleBranch
      className="ms-auto flex items-center gap-1"
    >
      <BranchPickerPrimitive.Previous className="icon-btn icon-btn-sm" title={c.previous} aria-label={c.previous}>
        <ArrowDown size={14} aria-hidden="true" className="rotate-90 rtl:-rotate-90" />
      </BranchPickerPrimitive.Previous>
      <span className="annot num" aria-live="polite">
        <BranchPickerPrimitive.Number /> / <BranchPickerPrimitive.Count />
      </span>
      <BranchPickerPrimitive.Next className="icon-btn icon-btn-sm" title={c.next} aria-label={c.next}>
        <ArrowDown size={14} aria-hidden="true" className="-rotate-90 rtl:rotate-90" />
      </BranchPickerPrimitive.Next>
    </BranchPickerPrimitive.Root>
  );
}

function Composer() {
  const c = useConciergeCopy();

  return (
    <ComposerPrimitive.Root className="flex items-end gap-2">
      <ComposerPrimitive.Input
        placeholder={c.placeholder}
        rows={1}
        className="field min-h-[44px] flex-1 resize-none py-2.5"
      />
      <ComposerPrimitive.Cancel className="btn btn-sm" aria-label={c.stop}>
        <Square size={13} aria-hidden="true" /> {c.stop}
      </ComposerPrimitive.Cancel>
      <ComposerPrimitive.Send className="btn btn-sm btn-copper" aria-label={c.send}>
        <Check size={14} aria-hidden="true" /> {c.send}
      </ComposerPrimitive.Send>
    </ComposerPrimitive.Root>
  );
}