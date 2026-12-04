import { NextResponse } from "next/server";
import { clearTokens, readAccessToken, readRefreshToken, storeTokens } from "@/lib/api/auth-cookie";
import { callAuth } from "@/lib/api/auth-backend";

/**
 * Who the cookies identify.
 *
 * The Python route reads an **access** token from the `Authorization` header and
 * rejects a refresh token as a type confusion, so the access cookie is what
 * authenticates this request.
 *
 * An access token lives 15 minutes and a refresh token fourteen days, so a
 * visitor who was signed in twenty minutes ago arrives here holding one token
 * the server calls expired and one it still honours. This route therefore
 * renews rather than reporting such a visitor as anonymous: it repeats the call
 * once with a rotated token pair. Without that, every signed-in session expires
 * after a quarter of an hour and reads as a sign-out — which is the one outcome
 * that must never be invented, in either direction.
 *
 * Renewal is attempted **only** when the store's own message says the token
 * expired. A revoked session and an expired one are both 401, but refreshing the
 * former trades a definite "signed out" for a second round trip that answers
 * the same thing, and a store that cannot issue tokens is a 502 rather than a
 * reason to try again.
 */
export async function GET() {
  const accessToken = await readAccessToken();
  if (!accessToken) {
    return NextResponse.json({ ok: true, account: null });
  }

  const first = await callAuth("/api/auth/session", "GET", undefined, accessToken);
  if (first.status === 200) {
    return NextResponse.json({ ok: true, account: first.account });
  }

  if (first.status !== 401 || !isExpired(first.error)) {
    if (first.status === 401) {
      // The server examined the credential and it is not a session. That is a
      // real answer, not a failure, so it reports no account.
      return NextResponse.json({ ok: true, account: null });
    }
    return NextResponse.json({ ok: false, error: first.error }, { status: 502 });
  }

  const renewed = await renew();
  if (renewed.status === 200) {
    return NextResponse.json({ ok: true, account: renewed.account });
  }
  if (renewed.status === 401) {
    return NextResponse.json({ ok: true, account: null });
  }
  return NextResponse.json({ ok: false, error: renewed.error }, { status: 502 });
}

/**
 * Trade the refresh token for a new pair and repeat the session read.
 *
 * The refresh token is sent to the Python server, which rotates it: the token
 * presented is spent and a fresh pair is issued. Both new cookies are written
 * before the second session call, because that call authenticates with the new
 * access token — reading first with the old one would just see it expired again.
 */
async function renew() {
  const refreshToken = await readRefreshToken();
  if (!refreshToken) {
    // No refresh token means nothing to renew with. The access token is spent,
    // so the cookies are dropped rather than left holding it.
    await clearTokens();
    return { status: 401 } as const;
  }

  const rotated = await callAuth("/api/auth/refresh", "POST", { refresh_token: refreshToken });
  if (rotated.status !== 200 || !rotated.accessToken || !rotated.refreshToken) {
    return rotated;
  }

  await storeTokens(rotated.accessToken, rotated.refreshToken);
  return callAuth("/api/auth/session", "GET", undefined, rotated.accessToken);
}

/**
 * Whether the store's message names expiry, rather than any other 401.
 *
 * Matching on the message is not a guess at an undocumented code: `ai/auth/
 * tokens.py` raises `TokenError("token expired")` for an expired token and
 * `SessionRevoked` for a superseded session version, and `sign_in_failure`
 * forwards the message verbatim. If that message ever changes, renewal stops
 * happening and a signed-in visitor is reported anonymous — so the message is
 * pinned to the value the store actually raises, not paraphrased here.
 */
function isExpired(error: string | undefined): boolean {
  return error === "token expired";
}
