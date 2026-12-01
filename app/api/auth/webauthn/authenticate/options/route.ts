import { NextResponse } from "next/server";
import { callAuth } from "@/lib/api/auth-backend";

/**
 * Start a passkey sign-in, before anything identifies the visitor.
 *
 * No token is read and none is sent, which is the whole point of this ceremony:
 * `navigator.credentials.get()` asks the authenticator, the authenticator names
 * the account, and the sign-in is proved by the credential rather than by a
 * session the visitor has not got one yet. Passing a token here would quietly
 * turn passkey sign-in into a two-step "prove who you are, then use the passkey",
 * which no visitor asked for.
 *
 * The options carry an empty `allowCredentials`, so the authenticator picks from
 * every credential it holds for this RP rather than from a list the browser sent.
 * That is what makes this usable as a "Sign in with a passkey" button on a page
 * with no email field.
 */
export async function POST() {
  const result = await callAuth("/api/auth/webauthn/authenticate/options", "POST");
  if (result.status !== 200 || !result.options) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true, options: result.options });
}