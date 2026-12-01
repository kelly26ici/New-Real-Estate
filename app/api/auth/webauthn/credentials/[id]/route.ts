import { NextResponse } from "next/server";
import { readAccessToken } from "@/lib/api/auth-cookie";
import { callAuth } from "@/lib/api/auth-backend";

/**
 * Drop one of the signed-in account's passkeys.
 *
 * The credential id travels in the path, so it is encoded: an id is base64url and
 * a raw one is safe to put in a path, but a caller could hand this route anything
 * and the upstream would receive whatever it decoded to. Encoding it here means
 * the value the browser saw is the value the server verifies.
 *
 * No cookies are written. Removing a credential does not change who the visitor
 * is, and minting a session here would sign out every tab they left open — the
 * same rule registration follows, for the same reason.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const token = await readAccessToken();

  const result = await callAuth(
    `/api/auth/webauthn/credentials/${encodeURIComponent(id)}`,
    "DELETE",
    undefined,
    token,
  );
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true });
}