"use client";

import type { ReactNode } from "react";
import { AssistantRuntimeProvider, useLocalRuntime } from "@assistant-ui/react";
import type { Locale } from "@/lib/i18n/config";
import { createConciergeAdapter } from "./concierge-adapter";

/**
 * The concierge thread's runtime, mounted once for the whole shell.
 *
 * assistant-ui owns everything on this surface — threading, streaming, message
 * state, branching, editing, regeneration, cancellation. What this file adds is
 * the one piece that is Atlas's: which locale to send, and the adapter that
 * speaks the answerer's protocol.
 *
 * It is mounted in `app/[lang]/layout.tsx`, inside `<AppProvider>`, rather than
 * in the sidebar panel, for two reasons that both follow from how the runtime
 * is built. First, this is a `LocalRuntime`: the page's route, filters and
 * compare list are registered on it through `useAssistantContext`, and those
 * calls only reach the provider they are under — page components are outside
 * the panel, so the panel is the wrong place to mount the provider. Second, the
 * panel opens and closes while the conversation must survive that; a provider
 * inside it would rebuild the thread each time.
 *
 * `AuiConfig`/`Tools` are deliberately absent. A toolkit exposes schemas to the
 * adapter through `context.tools`, but this is a `LocalRuntime`, and
 * `LocalThreadRuntimeCore` never executes them: execution is wired only in
 * `ExternalStoreThreadRuntimeCore`, which instantiates the tracker that calls
 * each tool's `execute`. Registering a toolkit here would advertise actions
 * nothing performs — a control that looks like it works and does not. The
 * actions the concierge takes are the ones the adapter performs: the cards it
 * emits as data, and the page context it reads.
 */
export function ConciergeRuntime({ lang, children }: { lang: Locale; children: ReactNode }) {
  const runtime = useLocalRuntime(createConciergeAdapter({ lang }));
  return <AssistantRuntimeProvider runtime={runtime}>{children}</AssistantRuntimeProvider>;
}