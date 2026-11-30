/**
 * The two session cookies the proxy holds for the browser.
 *
 * The Python server distinguishes an access token from a refresh token by a
 * `typ` claim and rejects a refresh token presented to `/api/auth/session`, which
 * takes an access token. So the proxy keeps both: the access token authenticates
 * the requests, and the refresh token is the long-lived one that survives a
 * reload. Both are `HttpOnly` because a script that could read either could
 * replay it from another origin.
 *
 * `sameSite: "lax"` blocks the cookies on cross-site posts. `secure` is skipped
 * in development because `http://localhost` is not `https://`, and a cookie the
 * browser drops is worse than one it keeps.
 */
import { cookies } from "next/headers";

export const ACCESS_COOKIE = "atlas_access";
export const REFRESH_COOKIE = "atlas_refresh";

const secure = process.env.NODE_ENV === "production";
const SHARED = { httpOnly: true, sameSite: "lax", secure, path: "/" } as const;

export async function storeTokens(access: string, refresh: string) {
  const jar = await cookies();
  jar.set(ACCESS_COOKIE, access, { ...SHARED, maxAge: 60 * 15 });
  jar.set(REFRESH_COOKIE, refresh, { ...SHARED, maxAge: 60 * 60 * 24 * 14 });
}

export async function readAccessToken(): Promise<string | undefined> {
  return (await cookies()).get(ACCESS_COOKIE)?.value;
}

export async function readRefreshToken(): Promise<string | undefined> {
  return (await cookies()).get(REFRESH_COOKIE)?.value;
}

/** Everything needed to revoke, captured before the cookies are dropped. */
export async function readAll(): Promise<{ access?: string; refresh?: string }> {
  const jar = await cookies();
  return {
    access: jar.get(ACCESS_COOKIE)?.value,
    refresh: jar.get(REFRESH_COOKIE)?.value,
  };
}

export async function clearTokens() {
  const jar = await cookies();
  jar.set(ACCESS_COOKIE, "", { ...SHARED, maxAge: 0 });
  jar.set(REFRESH_COOKIE, "", { ...SHARED, maxAge: 0 });
}