"use client";

import { usePathname } from "next/navigation";
import { useAssistantInstructions, useAssistantContext } from "@assistant-ui/react";
import { useApp } from "@/components/providers/AppProvider";
import { parseQuery } from "@/lib/search";

/**
 * What the concierge knows about the page, and how it is told.
 *
 * `useAssistantContext` registers `{ getModelContext: () => ({ system: text }) }`,
 * and the runtime calls it when a run starts. So a string built here is what the
 * answerer is told — there is no second channel, and no structured page object
 * reaches it. That is also why this file does not try to make the concierge *do*
 * anything to the page; see the note on actions below.
 *
 * Three constraints from this codebase:
 *
 * - **No `useSearchParams()` in this tree.** It opts any client component in the
 *   shell out of static rendering and needs a `<Suspense>` boundary
 *   (`docs/DEV_GUIDE.md`); `Header.tsx:34` documents dodging it the same way.
 *   `usePathname()` is not affected, so that is the only navigation subscription
 *   here.
 * - **Read `window.location.search` at send time, not state.** `getContext`
 *   runs per run, not per render — the location is what the page is showing at
 *   the instant the question was asked. React state would be a render-time
 *   snapshot.
 * - **Read the query with `parseQuery`, never a second parser.** It is the one
 *   reader of a listings query string; a second interpretation could only ever
 *   disagree with the one the page itself is showing.
 */

/** Route → the nav label for it. Exported for `ConciergeSidebar`, which shows
 * the same cue as a chip; the route table lives in one place. */
export function routeLabel(pathname: string | null, t: ReturnType<typeof useApp>["t"]): string | null {
  if (!pathname) return null;
  // Both the listings index and a single listing: `includes("/properties")`,
  // not `includes("/properties/")`, which matches the detail route alone and
  // leaves the index — the page most concierge questions are asked from —
  // without a context cue.
  if (pathname.includes("/properties")) return t.nav.listings;
  if (pathname.includes("/buy")) return t.nav.buy;
  if (pathname.includes("/rent")) return t.nav.rent;
  if (pathname.includes("/neighborhoods")) return t.nav.neighborhoods;
  if (pathname.includes("/developments")) return t.nav.developments;
  if (pathname.includes("/compare")) return t.nav.compare;
  return null;
}

/** The active filters, in the vocabulary the URL and the answerer already share.
 * Returns null when no filter is active, so an unfiltered page reads as one line
 * rather than an empty clause. */
function filtersLine(search: string): string | null {
  const q = parseQuery(new URLSearchParams(search));
  const parts: string[] = [];
  if (q.purpose) parts.push(q.purpose === "rent" ? "for rent" : "for sale");
  if (q.neighborhood) parts.push(`neighborhood ${q.neighborhood}`);
  if (q.types?.length) parts.push(`type ${q.types.join(",")}`);
  if (q.styles?.length) parts.push(`style ${q.styles.join(",")}`);
  if (q.beds !== undefined) parts.push(`at least ${q.beds} bedrooms`);
  if (q.baths !== undefined) parts.push(`at least ${q.baths} bathrooms`);
  if (q.minPrice !== undefined) parts.push(`price from ${q.minPrice}`);
  if (q.maxPrice !== undefined) parts.push(`price to ${q.maxPrice}`);
  if (q.minArea !== undefined) parts.push(`area from ${q.minArea} m²`);
  if (q.maxArea !== undefined) parts.push(`area to ${q.maxArea} m²`);
  if (q.furnished) parts.push(`furnished ${q.furnished}`);
  if (q.amenities?.length) parts.push(`with ${q.amenities.join(", ")}`);
  if (q.completion) parts.push(`completion ${q.completion}`);
  if (q.developmentId) parts.push(`development ${q.developmentId}`);
  if (q.q) parts.push(`search "${q.q}"`);
  return parts.length ? parts.join("; ") : null;
}

/**
 * Register the concierge's knowledge of the page.
 *
 * This component renders nothing. It is mounted once, inside
 * `<ConciergeRuntime>` in `app/[lang]/layout.tsx` — inside the provider is the
 * whole point, because both hooks register through `aui.modelContext`, which is
 * scoped to the nearest runtime. A page component outside the panel can only
 * register if the provider is also outside the panel; that is the reason the
 * runtime was hoisted out of the sidebar.
 *
 * On actions, and why there are none here: this is a `LocalRuntime`, and
 * `LocalThreadRuntimeCore` never executes tools. The tracker that calls a
 * tool's `execute` is instantiated only by `ExternalStoreThreadRuntimeCore`,
 * so registering `apply_filters`, `open_property` or `pin_to_compare` would
 * advertise three things the concierge can do while nothing would ever call
 * them. Those three outcomes exist, delivered by controls the visitor
 * initiates: the answer's cards link to the listing, and the compare tray
 * holds the existing `toggleCompare` with its cap of 3. This file only tells
 * the answerer what the page shows; it never changes the page.
 */
export function ConciergePageContext() {
  const pathname = usePathname();
  const { t, compare } = useApp();

  useAssistantInstructions({
    instruction:
      "You are the Atlas concierge, answering questions about the Atlas catalogue. " +
      "Answer only from the catalogue rows you are given, never from memory or invention. " +
      "When you name a listing, use the title the listing is shown under.",
  });

  useAssistantContext({
    getContext: () => {
      const lines: string[] = [];
      const route = routeLabel(pathname, t);
      const search = typeof window === "undefined" ? "" : window.location.search;
      const filters = filtersLine(search);
      lines.push(route ? `The visitor is on: ${route}.` : "The visitor is browsing the Atlas site.");
      if (filters) lines.push(`Active filters: ${filters}.`);
      if (compare.length) lines.push(`Comparing ${compare.length} listings: ${compare.join(", ")}.`);
      lines.push("The answer must be in the same language as the visitor's question.");
      return lines.join("\n");
    },
  });

  return null;
}