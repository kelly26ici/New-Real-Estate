import { NextResponse } from "next/server";
import { callLeads } from "@/lib/api/leads";

/**
 * The pipeline board, and the form that captures a lead onto it.
 *
 * Both forward to `ai/`, attach the session from the `HttpOnly` cookie, and pass
 * the Python server's own status and message back. The board is a `GET` that
 * needs a session because a lead is a person's contact details: an anonymous
 * request is refused rather than answered with an empty board, which would look
 * like a pipeline nobody has worked.
 */
export async function GET() {
  const result = await callLeads("/api/leads/pipeline", "GET");
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true, ...result.data });
}

/**
 * Capture one lead. `X-Agent-Name` is forwarded when the caller sends it, so a
 * program acting on the operator's behalf is recorded as one; it is never
 * generated here, because a name invented at the proxy would make an operator's
 * own call look like a program's.
 */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }
  const agent = request.headers.get("x-agent-name") ?? undefined;
  const result = await callLeads("/api/leads", "POST", body, agent);
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true, ...result.data });
}