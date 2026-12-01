import { NextResponse } from "next/server";
import { clearTokens, readAll } from "@/lib/api/auth-cookie";
import { callAuth } from "@/lib/api/auth-backend";

/**
 * Sign out on the server as well as here.
 *
 * Dropping the cookies alone forgets the session for this browser and no one
 * else: the refresh token the server signed is still a refresh token it will
 * honour. So the revoke is sent first, and the answer is reported rather than
 * assumed — a 502 is a failure the visitor must hear about, not a "signed out"
 * that leaves a working token behind.
 */
export async function POST() {
  const { refresh } = await readAll();

  if (!refresh) {
    await clearTokens();
    return NextResponse.json({ ok: true });
  }

  const result = await callAuth("/api/auth/logout", "POST", { refresh_token: refresh });
  await clearTokens();

  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true });
}