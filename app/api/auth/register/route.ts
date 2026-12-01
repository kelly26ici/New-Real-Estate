import { NextResponse } from "next/server";
import { storeTokens } from "@/lib/api/auth-cookie";
import { callAuth } from "@/lib/api/auth-backend";

/** Sign up. Same shape as sign-in: one account, one cookie, no token in the body. */
export async function POST(request: Request) {
  let credentials: { email?: string; password?: string };
  try {
    credentials = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const result = await callAuth("/api/auth/register", "POST", credentials);
  if (result.status !== 200 || !result.accessToken || !result.refreshToken) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  await storeTokens(result.accessToken, result.refreshToken);
  return NextResponse.json({ ok: true, account: result.account });
}