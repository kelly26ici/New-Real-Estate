import { NextResponse } from "next/server";
import { readAccessToken } from "@/lib/api/auth-cookie";
import { callAuth } from "@/lib/api/auth-backend";

/**
 * Finish a passkey registration with the credential the authenticator produced.
 *
 * The body is the browser's `PublicKeyCredential.toJSON()` result and the
 * challenge it echoed back, forwarded untouched. This route inspects neither: the
 * upstream one already checked the challenge against the ceremony it started, and
 * a proxy that validated the shape would be a second, disagreeing definition of
 * what a credential is.
 *
 * No cookies are written. A registration happens while the visitor is already
 * signed in, so the session it opened with stays the session — minting a new one
 * here would sign out every tab the visitor left open.
 */
export async function POST(request: Request) {
  let body: { credential?: unknown; challenge?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const result = await callAuth(
    "/api/auth/webauthn/register",
    "POST",
    body,
    await readAccessToken(),
  );
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true });
}