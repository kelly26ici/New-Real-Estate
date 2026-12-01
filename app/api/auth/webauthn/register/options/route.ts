import { NextResponse } from "next/server";
import { readAccessToken } from "@/lib/api/auth-cookie";
import { callAuth } from "@/lib/api/auth-backend";

/**
 * Start a passkey registration for the account the session cookie names.
 *
 * A POST with no body, because the upstream route takes no request body either:
 * the account comes from the bearer token, so there is nothing for a caller to
 * choose and nothing to validate here.
 *
 * The options travel to the browser unmodified. They carry the challenge the
 * ceremony is verified against, so a proxy that re-encoded or reordered them
 * would be a second author of something it does not own — and the ceremony fails
 * later, in the browser, for a reason this file never saw.
 */
export async function POST() {
  const token = await readAccessToken();

  const result = await callAuth("/api/auth/webauthn/register/options", "POST", undefined, token);
  if (result.status !== 200 || !result.options) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true, options: result.options });
}