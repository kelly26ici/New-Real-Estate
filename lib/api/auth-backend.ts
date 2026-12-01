/**
 * The server half of sign-in: this site's routes speak to the Python server in
 * `ai/`, and the browser speaks only to them.
 *
 * Three reasons this indirection exists rather than the browser calling
 * `ai/app/main.py` directly:
 *
 * 1. **The tokens never reach the browser.** They live in `HttpOnly` cookies, so
 *    a script running on the page cannot read them. A token in `localStorage`
 *    would be one XSS away from exfiltration.
 * 2. **The signing key and the store never leave the server.** `ai/` holds the
 *    account file; nothing here exposes its path or its contents.
 * 3. **One origin.** The browser's requests are same-origin, which is what makes
 *    an `HttpOnly` cookie usable at all.
 *
 * On failure the proxy returns the Python server's own message and status rather
 * than substituting its own: the store already refuses to disclose which half of
 * a credential was wrong, and a reworded message would be a second, inconsistent
 * version of a rule decided in one place.
 */

/** Where the Python server listens. Server-only; never prefixed with NEXT_PUBLIC_. */
const PYTHON_ORIGIN = process.env.AI_SERVER_URL ?? "http://127.0.0.1:8000";

interface AccountPayload {
  id: string;
  email: string;
  session_version: number;
}

export interface UpstreamResult {
  status: number;
  /** What the page's component may read: the account and nothing else. */
  account?: AccountPayload;
  /** The store's message, already safe to show a visitor. */
  error?: string;
  /**
   * The refresh token, for the proxy to park in the cookie. It stops at the
   * proxy: no route that returns JSON to the browser includes it.
   */
  refreshToken?: string;
  /** The access token, for the proxy to attach to the next upstream call. */
  accessToken?: string;
  /**
   * The passkey ceremony options, verbatim. `callAuth` returns nothing it does
   * not name, so a ceremony whose options were dropped here would hand the
   * browser no challenge — and a ceremony with no challenge is not one this
   * server started, so it could never be completed.
   */
  options?: Record<string, unknown>;
  /**
   * The credential list an account holds, verbatim. `callAuth` returns nothing it
   * does not name, so a list dropped here would show a visitor who has passkeys
   * an empty one — which reads as "you have none to remove", the opposite of the
   * truth, for a reason this file caused.
   */
  credentials?: Record<string, unknown>[];
}

/**
 * One call to the Python server.
 *
 * The method is stated rather than inferred. It was `body === undefined ? "GET"
 * : "POST"`, which read as "no body means GET" — a rule that holds only while
 * every route is one of the two. A DELETE has no body either, so it was sent as a
 * POST and answered 405; passing `{}` to work around that made the verb depend on
 * the caller remembering to fake a body.
 *
 * `token` is whatever that route needs — the access token for a session lookup,
 * or nothing at all for a sign-in — and it travels in the `Authorization`
 * header, because that endpoint reads a bearer token and a body field would
 * never reach it.
 */
export async function callAuth(
  path: string,
  method: "GET" | "POST" | "DELETE" = "POST",
  body?: unknown,
  token?: string,
): Promise<UpstreamResult> {
  const res = await fetch(`${PYTHON_ORIGIN}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json()) as {
    ok?: boolean;
    account?: AccountPayload;
    error?: string;
    access_token?: string;
    refresh_token?: string;
    options?: Record<string, unknown>;
    credentials?: Record<string, unknown>[];
  };

  if (!res.ok) {
    return { status: res.status, error: json.error ?? "unknown" };
  }
  return {
    status: 200,
    account: json.account,
    error: json.error,
    refreshToken: json.refresh_token,
    accessToken: json.access_token,
    options: json.options,
    credentials: json.credentials,
  };
}