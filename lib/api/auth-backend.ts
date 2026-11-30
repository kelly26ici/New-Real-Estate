/**
 * The server half of sign-in: this site's routes speak to the Python server in
 * `ai/`, and the browser speaks only to them.
 *
 * Three reasons this indirection exists rather than the browser calling
 * `ai/app/main.py` directly:
 *
 * 1. **The tokens never reach the browser.** The refresh token lives in an
 *    `HttpOnly` cookie, so a script running on the page cannot read it. A token
 *    in `localStorage` would be one XSS away from exfiltration.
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
import { apiConfig } from "./config";

/** Where the Python server listens. Server-only; never prefixed with NEXT_PUBLIC_. */
const PYTHON_ORIGIN = process.env.AI_SERVER_URL ?? "http://127.0.0.1:8000";

/** Protected by the cookie the proxy sets, so the browser cannot forge it. */
export const SESSION_COOKIE = "atlas_refresh";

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
}

export async function callAuth(path: string, body?: unknown, refreshToken?: string): Promise<UpstreamResult> {
  const res = await fetch(`${PYTHON_ORIGIN}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(refreshToken ? { Authorization: `Bearer ${refreshToken}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json()) as {
    ok?: boolean;
    account?: AccountPayload;
    error?: string;
    access_token?: string;
    refresh_token?: string;
  };

  if (!res.ok) {
    return { status: res.status, error: json.error ?? "unknown" };
  }
  return { status: 200, account: json.account, error: json.error };
}

/** The refresh token the proxy hands to the Python server with a cookie's value. */
export const tokenFromCookie = (value: string | undefined) => value;

export const backendConfigured = () => apiConfig.dataSource !== "demo" && Boolean(apiConfig.backendUrl);