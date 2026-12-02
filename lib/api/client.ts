import { serializeQuery } from "@/lib/search";
import type {
  Agent, ApiError, Development, InquiryInput, Neighborhood, Paged, Property, PropertyQuery,
  SubmissionResult, ValuationRequestInput, ViewingRequestInput,
} from "./types";
import type { ErrorKey } from "./validation";

/** Browser-side typed client for our own /api routes (never talks to the backend directly). */
async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return (await res.json()) as T;
}

export const fetchProperties = (q: PropertyQuery, signal?: AbortSignal) =>
  getJson<Paged<Property>>(`/api/properties?${serializeQuery(q)}`, signal);
export const fetchNeighborhoods = (signal?: AbortSignal) => getJson<Neighborhood[]>("/api/neighborhoods", signal);
export const fetchAgents = (signal?: AbortSignal) => getJson<Agent[]>("/api/agents", signal);
export const fetchDevelopments = (signal?: AbortSignal) => getJson<Development[]>("/api/developments", signal);

export type SubmitOutcome =
  | { ok: true; result: SubmissionResult }
  | { ok: false; error: string; fieldErrors?: Record<string, ErrorKey> };

async function post(url: string, body: unknown): Promise<SubmitOutcome> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = (await res.json()) as SubmissionResult | (ApiError & { fieldErrors?: Record<string, ErrorKey> });
    if (res.ok && json.ok) return { ok: true, result: json as SubmissionResult };
    const err = json as ApiError & { fieldErrors?: Record<string, ErrorKey> };
    return { ok: false, error: err.error ?? "error", fieldErrors: err.fieldErrors };
  } catch {
    return { ok: false, error: "network" };
  }
}

export const postInquiry = (i: InquiryInput) => post("/api/inquiries", i);
export const postViewingRequest = (i: ViewingRequestInput) => post("/api/viewing-requests", i);
export const postValuationRequest = (i: ValuationRequestInput) => post("/api/valuation-requests", i);

/* ------------------------------ lead pipeline ---------------------------
 * The workspace board's half of the pipeline. The browser speaks only to
 * /api/leads/*; those routes forward to Python in `lib/api/leads.ts`, attach
 * the session cookie and pass Python's own status and message through, so a
 * store refusal and a network failure stay distinguishable here.
 *
 * These are a person's contact details, so an anonymous request is answered
 * with the server's refusal rather than with an empty board — an empty board
 * would read as a pipeline nobody has worked.
 */

/**
 * The five stages, in order.
 *
 * The server owns which stages exist — `ai/leads/models.py` holds the tuple.
 * This union is the browser's half of that contract, and `isLeadStage` is the
 * check that enforces it: a server that adds or renames a stage answers the
 * board with a refusal naming it, rather than getting a column the board has no
 * word for.
 */
export type LeadStage = "new" | "contacted" | "qualified" | "offer" | "closed";
const LEAD_STAGES: readonly LeadStage[] = ["new", "contacted", "qualified", "offer", "closed"];
function isLeadStage(value: unknown): value is LeadStage {
  return typeof value === "string" && (LEAD_STAGES as readonly unknown[]).includes(value);
}

export interface LeadRow {
  id: string;
  name: string;
  reference: string;
  stage: LeadStage;
  /**
   * The contact's own details, which the board does not render: it is filed
   * for the operator's outreach, not for a column of cards on a shared screen.
   */
  contact: string;
  note: string;
  created_at: string;
}
export interface LeadPipeline {
  stages: LeadStage[];
  columns: Record<LeadStage, LeadRow[]>;
}

export type PipelineOutcome =
  | { ok: true; pipeline: LeadPipeline }
  /** A real answer: 401 signed out, 502 the Python server unreachable, 500 the store refused. */
  | { ok: false; status: number; error: string };
export type MoveOutcome =
  | { ok: true }
  /** A real answer, with the server's own message — never a silent no-op. */
  | { ok: false; status: number; error: string };

/**
 * The board as the server holds it.
 *
 * A thrown fetch is reported as `network` rather than swallowed: the caller has
 * to be able to tell an unreachable pipeline from an unreachable one's empty
 * board, and the two must never look alike.
 */
export async function fetchPipeline(): Promise<PipelineOutcome> {
  let response: Response;
  try {
    response = await fetch("/api/leads", { headers: { Accept: "application/json" } });
  } catch {
    return { ok: false, status: 502, error: "network" };
  }

  let json: { ok?: boolean; error?: string; stages?: unknown; columns?: LeadPipeline["columns"] };
  try {
    json = (await response.json()) as typeof json;
  } catch {
    // The route answered with something that is not JSON: a failure of the
    // route, not an empty pipeline, and never to be read as one.
    return { ok: false, status: response.status, error: "pipeline_returned_no_json" };
  }
  if (!response.ok || json.ok !== true) {
    return {
      ok: false,
      status: response.status,
      error: typeof json.error === "string" ? json.error : "unknown",
    };
  }
  if (!Array.isArray(json.stages)) {
    // A 2xx with no stage list is a broken answer, not a board with no stages.
    return { ok: false, status: response.status, error: "pipeline_returned_no_stages" };
  }
  if (!json.stages.every(isLeadStage)) {
    // The server named a stage the browser has no word for. Rendering it anyway
    // would show a column the select cannot move anything into.
    return { ok: false, status: response.status, error: "pipeline_returned_unknown_stage" };
  }
  const columns = json.columns;
  if (columns !== undefined && typeof columns !== "object") {
    return { ok: false, status: response.status, error: "pipeline_returned_bad_columns" };
  }
  return {
    ok: true,
    pipeline: {
      stages: json.stages as LeadStage[],
      columns: (columns ?? {}) as LeadPipeline["columns"],
    },
  };
}

/**
 * Move one lead to another stage.
 *
 * The body carries only the id and the stage: the store owns every other field
 * of a lead, so a body that restated one would be a second place for it to be
 * edited.
 *
 * `X-Agent-Name` is never set here. The header names a program acting for the
 * operator, and a name invented in the browser would record the operator's own
 * move as a program's — the exact opposite of what the activity log is for.
 */
export async function moveStage(id: string, stage: LeadStage): Promise<MoveOutcome> {
  let response: Response;
  try {
    response = await fetch(`/api/leads/${id}/stage`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ id, stage }),
    });
  } catch {
    return { ok: false, status: 502, error: "network" };
  }
  let json: { ok?: boolean; error?: string };
  try {
    json = (await response.json()) as typeof json;
  } catch {
    return { ok: false, status: response.status, error: "pipeline_returned_no_json" };
  }
  if (!response.ok || !json.ok) {
    return {
      ok: false,
      status: response.status,
      error: typeof json.error === "string" ? json.error : "unknown",
    };
  }
  return { ok: true };
}

/**
 * One change recorded against one lead.
 *
 * `before` and `after` are the lead's own stage names, and either may be absent:
 * a capture has no previous stage, so `before` is nothing there rather than a
 * value made up to fill the column.
 */
export interface ActivityRow {
  id: string;
  lead_id: string;
  at: string;
  actor: string;
  action: "captured" | "stage";
  before: string | null;
  after: string | null;
  detail: Record<string, unknown>;
}

export type ActivityOutcome =
  | { ok: true; entries: ActivityRow[] }
  /** A real answer: 401 signed out, 404 the lead does not exist, 502 the Python server unreachable. */
  | { ok: false; status: number; error: string };

/**
 * Everything recorded against one lead, in order, oldest first.
 *
 * A 404 is the lead's own answer and is reported as such rather than as an empty
 * list: "nothing has happened to this lead" and "there is no such lead" are
 * different facts, and only one of them is true here.
 */
export async function fetchActivity(leadId: string): Promise<ActivityOutcome> {
  let response: Response;
  try {
    response = await fetch(`/api/leads/${encodeURIComponent(leadId)}/activity`, {
      headers: { Accept: "application/json" },
    });
  } catch {
    return { ok: false, status: 502, error: "network" };
  }
  let json: { ok?: boolean; error?: string; activity?: unknown };
  try {
    json = (await response.json()) as typeof json;
  } catch {
    return { ok: false, status: response.status, error: "pipeline_returned_no_json" };
  }
  if (!response.ok || json.ok !== true) {
    return {
      ok: false,
      status: response.status,
      error: typeof json.error === "string" ? json.error : "unknown",
    };
  }
  if (!Array.isArray(json.activity)) {
    // A 2xx with no entry list is a broken answer, not a lead nothing happened to.
    return { ok: false, status: response.status, error: "activity_returned_no_entries" };
  }
  return { ok: true, entries: json.activity as ActivityRow[] };
}
