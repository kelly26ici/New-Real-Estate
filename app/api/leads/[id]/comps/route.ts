import { NextResponse } from "next/server";
import { callLeads } from "@/lib/api/leads";

type Params = { params: Promise<{ id: string }> };

/**
 * The comparable sales attached to one lead, and the form that adds one.
 *
 * Both forward to `ai/`, attach the session from the `HttpOnly` cookie, and pass
 * the Python server's own status and message back. A comp belongs to the lead it
 * was gathered against, so attaching one to a lead that does not exist is the
 * store's 404 — a comp with no lead is a record nothing can reach.
 */
export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  const result = await callLeads(`/api/leads/${id}/comps`, "GET");
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true, ...result.data });
}

/** `X-Agent-Name` is forwarded when the caller sends it, never generated here. */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }
  const agent = request.headers.get("x-agent-name") ?? undefined;
  const result = await callLeads(`/api/leads/${id}/comps`, "POST", body, agent);
  if (result.status !== 200) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true, ...result.data });
}