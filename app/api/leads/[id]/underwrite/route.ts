import { NextResponse } from "next/server";
import { callLeads } from "@/lib/api/leads";

type Params = { params: Promise<{ id: string }> };

/**
 * Run the calculation for one lead.
 *
 * Every run is a new snapshot, so a second run does not overwrite the first: the
 * caller posts the four assumptions and the store keeps the result beside them.
 * An assumption the calculation cannot use is refused by the store as a 422
 * naming which one, because a snapshot that cannot be reproduced is an assertion
 * rather than a record.
 *
 * `X-Agent-Name` is forwarded when the caller sends it. It matters more here than
 * anywhere else in the pipeline: the snapshot records the actor that ran it, so a
 * run the operator did not make is distinguishable in the list.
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
  const result = await callLeads(`/api/leads/${id}/underwrite`, "POST", body, agent);
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true, ...result.data });
}