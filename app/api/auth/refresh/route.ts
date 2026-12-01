import { NextResponse } from "next/server";
import { readRefreshToken, storeTokens } from "@/lib/api/auth-cookie";
import { callAuth } from "@/lib/api/auth-backend";

/**
 * A reload after the access token's 15 minutes are up. The browser never sees
 * this happen: the session route is the only place a stale access token is
 * noticed, and this is the only route that fixes it.
 *
 * A refresh token that fails returns the Python server's own status — 401 for a
 * credential that is no longer a session, 409 shape for a family already
 * revoked — because the store already decided which reasons it discloses.
 */
export async function POST() {
  const refreshToken = await readRefreshToken();
  if (!refreshToken) {
    return NextResponse.json({ ok: false, error: "no session" }, { status: 401 });
  }

  const result = await callAuth("/api/auth/refresh", "POST", { refresh_token: refreshToken });
  if (result.status !== 200 || !result.accessToken || !result.refreshToken) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  await storeTokens(result.accessToken, result.refreshToken);
  return NextResponse.json({ ok: true });
}