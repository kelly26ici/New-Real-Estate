import { NextResponse } from "next/server";
import { callLeads } from "@/lib/api/leads";

type Params = { params: Promise<{ id: string }> };

/**
 * One lead, and the action that removes it.
 *
 * Both forward to `ai/`, attach the session from the `HttpOnly` cookie, and pass
 * the Python server's own status and message back. A missing lead is a 404 the
 * store produced, not an empty answer this route would have to invent: "no such
 * lead" is not "no leads", and the board shows the difference.
 */
export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  const result = await callLeads(`/api/leads/${id}`, "GET");
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true, ...result.data });
}

/** Delete a lead and everything that belongs only to it, as the store does it. */
export async function DELETE(request: Request, { params }: Params) {
  const { id } = await params;
  const result = await callLeads(`/api/leads/${id}`, "DELETE");
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true, ...result.data });
}