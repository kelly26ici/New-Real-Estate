import { NextResponse } from "next/server";
import { storeTokens } from "@/lib/api/auth-cookie";
import { callAuth } from "@/lib/api/auth-backend";

/**
 * Sign in. The refresh token the Python server returns is parked in the
 * `HttpOnly` cookie and never forwarded to the browser; the response carries the
 * account and the store's message, nothing else.
 */
export async function POST(request: Request) {
  let credentials: { email?: string; password?: string };
  try {
    credentials = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const result = await callAuth("/api/auth/login", "POST", credentials);
  if (result.status !== 200 || !result.accessToken || !result.refreshToken) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  await storeTokens(result.accessToken, result.refreshToken);
  return NextResponse.json({ ok: true, account: result.account });
}