import { NextResponse } from "next/server";
import { readAccessToken } from "@/lib/api/auth-cookie";
import { callAuth } from "@/lib/api/auth-backend";

/**
 * Who the cookies identify.
 *
 * The Python route reads an **access** token from the `Authorization` header and
 * rejects a refresh token as a type confusion, so the access cookie is what
 * authenticates this request. A missing access token means a reload is due —
 * handled by the refresh route, not here.
 *
 * 401 is a real answer — the server looked and the credential is not a session —
 * so it returns no account rather than a placeholder. Anything else is a failure
 * and is reported with its own status, because a visitor signed in an instant
 * ago being told they are anonymous is a broken connection wearing the costume
 * of a successful answer.
 */
export async function GET() {
  const accessToken = await readAccessToken();
  if (!accessToken) {
    return NextResponse.json({ ok: true, account: null });
  }

  const result = await callAuth("/api/auth/session", "GET", undefined, accessToken);
  if (result.status === 401) {
    return NextResponse.json({ ok: true, account: null });
  }
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 502 });
  }
  return NextResponse.json({ ok: true, account: result.account });
}