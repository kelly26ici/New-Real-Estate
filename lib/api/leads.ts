/**
 * The browser's half of the lead pipeline: these routes speak to the Python
 * server in `ai/`, and the workspace components speak only to them.
 *
 * The same three reasons the auth proxy in `lib/api/auth-backend.ts` gives for
 * its indirection apply here, and one more specific to leads:
 *
 * 1. **The access token never reaches the browser.** It is read from the
 *    `HttpOnly` cookie and attached here, server-side.
 * 2. **The store's path never leaves the server.** `ai/` holds the lead file;
 *    nothing here exposes where it is.
 * 3. **One origin.** The browser's requests are same-origin.
 * 4. **`X-Agent-Name` is forwarded, not invented.** A program acting on the
 *    operator's behalf names itself, and the activity log records it. This file
 *    passes the header through when the caller sends it; it does not generate
 *    one, because a name invented at the proxy would make an operator's own call
 *    look like a program's.
 *
 * A lead is a person's contact details and their intent to buy, so every call
 * here requires the session the auth routes established. There is no anonymous
 * path: an anonymous request is refused rather than answered with an empty board,
 * which would read as a pipeline with no leads in it.
 */

import { readAccessToken } from "@/lib/api/auth-cookie";

/** Where the Python server listens. Server-only; never prefixed with NEXT_PUBLIC_. */
const PYTHON_ORIGIN = process.env.AI_SERVER_URL ?? "http://127.0.0.1:8000";

/** What the pipeline's routes answer with. Returns its own shapes, not auth's. */
export interface UpstreamPayload {
  status: number;
  /** The parsed body on a 2xx. */
  data?: Record<string, unknown>;
  /** The store's own message, already safe to show a visitor. */
  error?: string;
}

/**
 * One call to the pipeline.
 *
 * The method is stated rather than inferred: a DELETE carries no body any more
 * than a GET does, so deriving the verb from the body's presence sends one of
 * them as the other and gets a 405 back.
 *
 * The body is forwarded verbatim rather than field by field. `lib/api/auth-backend.ts`
 * names the fields it returns because auth's answers are fixed and a field left
 * unnamed would silently not arrive; a lead's answer is whatever the store holds,
 * and a lead whose note was dropped in transit would be a lead this proxy had
 * quietly edited.
 */
export async function callLeads(
  path: string,
  method: "GET" | "POST" | "PATCH" | "DELETE" = "GET",
  body?: unknown,
  agent?: string,
): Promise<UpstreamPayload> {
  const token = await readAccessToken();

  let res: Response;
  try {
    res = await fetch(`${PYTHON_ORIGIN}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(agent ? { "X-Agent-Name": agent } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    // The Python server did not answer at all. That is not "the pipeline is
    // empty" and it is not the store's refusal — it is this site being unable to
    // reach its own backend, which the caller must be able to tell apart.
    return { status: 502, error: "pipeline_unreachable" };
  }

  let json: Record<string, unknown>;
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    return { status: 502, error: "pipeline_returned_no_json" };
  }

  if (!res.ok) {
    return { status: res.status, error: typeof json.error === "string" ? json.error : "unknown" };
  }
  return { status: 200, data: json };
}