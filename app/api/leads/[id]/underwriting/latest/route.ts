import { NextResponse } from "next/server";
import { callLeads } from "@/lib/api/leads";

type Params = { params: Promise<{ id: string }> };

/**
 * The most recent underwriting snapshot for one lead.
 *
 * A lead that has never been run answers with a null snapshot rather than an
 * error: "no snapshot yet" is a real state a freshly captured lead is in, and it
 * is not the same as a lead that does not exist — which the store answers as a
 * 404. The two are kept apart so the scorecard can show a dash.
 */
export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  const result = await callLeads(`/api/leads/${id}/underwriting/latest`, "GET");
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true, ...result.data });
}