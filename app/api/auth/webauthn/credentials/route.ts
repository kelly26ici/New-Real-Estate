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
 * A non-200 is reported with its own status and sentence rather than turned into
 * an empty list. "Not signed in" and "holds no passkeys" are different answers,
 * and a visitor whose session expired would otherwise be told they have nothing
 * to remove — which is true of an empty account and false of theirs.
 */
export async function GET() {
  const token = await readAccessToken();

  const result = await callAuth("/api/auth/webauthn/credentials", "GET", undefined, token);
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true, credentials: result.credentials ?? [] });
}