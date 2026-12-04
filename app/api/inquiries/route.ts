import { NextResponse } from "next/server";
import { submitInquiry } from "@/lib/api/inquiries";
import { parseInquiryInput, validateInquiry } from "@/lib/api/validation";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }
  const inquiry = parseInquiryInput(body);
  const fieldErrors = validateInquiry(inquiry);
  if (Object.keys(fieldErrors).length) {
    return NextResponse.json({ ok: false, error: "validation", fieldErrors }, { status: 422 });
  }
  try {
    return NextResponse.json(await submitInquiry(inquiry), { status: 201 });
  } catch {
    return NextResponse.json({ ok: false, error: "upstream" }, { status: 502 });
  }
}
