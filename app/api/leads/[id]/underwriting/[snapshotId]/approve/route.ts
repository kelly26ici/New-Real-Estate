import { NextResponse } from "next/server";
import { callLeads } from "@/lib/api/leads";

type Params = { params: Promise<{ id: string; snapshotId: string }> };

/**
 * Record a human's approval of one snapshot.
 *
 * The rule is decided in the store, not here: `ai/leads/store.py` refuses an
 * actor that names a program, so this route forwards whatever the caller sent
 * and passes the refusal back. A session carrying `X-Agent-Name` is refused with
 * 403 and the store's own message, because approving a calculation is a decision
 * and a name that identifies a program has not made one.
 *
 * Forwarding the agent header rather than filtering it here is deliberate. This
 * route cannot decide that some other header combination is safe — a second
 * judgement about who may approve would eventually disagree with the store's,
 * and the store's is the one the snapshot's `approved_by` field depends on.
 */
export async function POST(request: Request, { params }: Params) {
  const { id, snapshotId } = await params;
  const agent = request.headers.get("x-agent-name") ?? undefined;
  const result = await callLeads(
    `/api/leads/${id}/underwriting/${snapshotId}/approve`,
    "POST",
    {},
    agent,
  );
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true, ...result.data });
}