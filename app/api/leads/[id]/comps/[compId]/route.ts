import { NextResponse } from "next/server";
import { callLeads } from "@/lib/api/leads";

type Params = { params: Promise<{ id: string; compId: string }> };

/**
 * Remove one comparable sale from one lead.
 *
 * The lead is named in the path as well as the comp, because a comp belongs to
 * the lead it was gathered against: the store matches both, so a comp id
 * belonging to a different lead is not found rather than deleted from the wrong
 * context.
 */
export async function DELETE(request: Request, { params }: Params) {
  const { id, compId } = await params;
  const result = await callLeads(`/api/leads/${id}/comps/${compId}`, "DELETE");
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true, ...result.data });
}