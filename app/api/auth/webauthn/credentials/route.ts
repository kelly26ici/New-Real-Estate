import { NextResponse } from "next/server";
import { readAccessToken } from "@/lib/api/auth-cookie";
import { callAuth } from "@/lib/api/auth-backend";

/**
 * The passkeys the signed-in account holds.
 *
 * A GET, because nothing is changed. The access cookie names the account, so
 * there is nothing for a caller to choose — a credential id in the query would
 * be one this route would have to check the account owns, which is the upstream
 * route's job and would be a second, disagreeing definition of ownership.
 *
 * 401 is passed through as an empty list rather than as a failure: the upstream
 * refused a request with no session, and "not signed in" and "no passkeys" are
 * two different answers that must not be collapsed into one.
 */
export async function GET() {
  const token = await readAccessToken();

  const result = await callAuth("/api/auth/webauthn/credentials", "GET", undefined, token);
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true, credentials: result.credentials ?? [] });
}