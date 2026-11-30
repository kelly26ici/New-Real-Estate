/**
 * The browser's half of sign-in.
 *
 * Every call goes to this site's own `/api/auth/*` routes, which proxy the Python
 * server in `ai/`: the tokens never reach the browser, and the refresh token in
 * particular lives in an `HttpOnly` cookie the page's JavaScript cannot read. A
 * visitor who signs in therefore sends no token a script could exfiltrate.
 *
 * The two outcomes are deliberately different shapes, because a failed sign-in
 * and a failed network are not the same thing and must not look alike: one is a
 * visitor-facing answer, the other is a broken connection that says nothing about
 * the credential.
 */

export interface Account {
  id: string;
  email: string;
  session_version: number;
}

export type SignInOutcome =
  | { ok: true; account: Account }
  | { ok: false; error: string };

/** The message a rejected credential arrives with, straight from the store. */
const signIn = async (path: string, body: unknown): Promise<SignInOutcome> => {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as { ok?: boolean; account?: Account; error?: string };
    if (res.ok && json.ok && json.account) return { ok: true, account: json.account };
    return { ok: false, error: json.error ?? "unknown" };
  } catch {
    return { ok: false, error: "network" };
  }
};

export const signInWithPassword = (email: string, password: string) =>
  signIn("/api/auth/login", { email, password });
/** Registration also sends a name, which sign-in does not ask for. */
export const register = (email: string, password: string, name: string) =>
  signIn("/api/auth/register", { email, password, name });
export const signOut = () => fetch("/api/auth/logout", { method: "POST" });

/**
 * The account the server currently recognises.
 *
 * `signed_out` is a real answer — the server examined the credential and it is
 * not a session. A network failure or a server error is `unknown`, never
 * `signed_out`: telling a signed-in visitor they are anonymous because a fetch
 * failed would hide the failure behind a successful-looking answer.
 */
export const currentAccount = async (): Promise<
  { ok: true; account: Account | null } | { ok: false; error: string }
> => {
  try {
    const res = await fetch("/api/auth/session", { headers: { Accept: "application/json" } });
    if (res.status === 401) return { ok: true, account: null };
    const json = (await res.json()) as { ok?: boolean; account?: Account | null; error?: string };
    if (res.ok) return { ok: true, account: json.account ?? null };
    return { ok: false, error: json.error ?? "unknown" };
  } catch {
    return { ok: false, error: "network" };
  }
};