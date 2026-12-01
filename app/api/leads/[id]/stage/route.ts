import { NextResponse } from "next/server";
import { callLeads } from "@/lib/api/leads";

type Params = { params: Promise<{ id: string }> };

/**
 * Move one lead to another stage.
 *
 * The stage the board was dragged to is forwarded as the caller sent it. The set
 * of legal stages is not restated here as a second list to check against: the
 * store refuses anything outside its five and answers 422 with the message that
 * says which, and a second list would be a second source of truth for what a
 * stage is — one that the store would still be free to disagree with.
 */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }
  const agent = request.headers.get("x-agent-name") ?? undefined;
  const result = await callLeads(`/api/leads/${id}/stage`, "POST", body, agent);
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true, ...result.data });
}