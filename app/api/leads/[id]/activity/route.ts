import { NextResponse } from "next/server";
import { callLeads } from "@/lib/api/leads";

type Params = { params: Promise<{ id: string }> };

/**
 * Everything that happened to one lead, in order.
 *
 * The lead's own entries and only them, because the store filters by the lead the
 * request names. A lead that does not exist is the store's 404 rather than an
 * empty list: a request about a lead that was never captured is a wrong
 * question, and answering it with "nothing has happened" hides that.
 */
export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  const result = await callLeads(`/api/leads/${id}/activity`, "GET");
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true, ...result.data });
}