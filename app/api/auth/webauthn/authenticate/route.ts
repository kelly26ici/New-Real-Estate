import { NextResponse } from "next/server";
import { storeTokens } from "@/lib/api/auth-cookie";
import { callAuth } from "@/lib/api/auth-backend";

/**
 * Finish a passkey sign-in, and hold the session it produced.
 *
 * The one passkey route that writes cookies: the ceremony ends by minting a
 * session, the same as a password sign-in, and the tokens go to the same
 * `HttpOnly` cookies so the rest of the app cannot tell the two apart. A visitor
 * who signed in with a passkey keeps the same 14-day refresh token they would
 * have got from a password.
 *
 * The body is forwarded untouched for the reason `register/route.ts` gives: the
 * upstream route verifies the signature against a key it already holds, and a
 * second shape check here would only be a place for the two to disagree.
 */
export async function POST(request: Request) {
  let body: { credential?: unknown; challenge?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const result = await callAuth("/api/auth/webauthn/authenticate", "POST", body);
  if (result.status !== 200 || !result.accessToken || !result.refreshToken) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  await storeTokens(result.accessToken, result.refreshToken);
  return NextResponse.json({ ok: true, account: result.account });
}