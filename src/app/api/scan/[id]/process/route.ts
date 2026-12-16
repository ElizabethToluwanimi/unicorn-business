import { NextResponse, type NextRequest } from "next/server";
import { apiContext, bad, limited } from "@/lib/api";
import { processDocument } from "@/lib/scan/process";
export const maxDuration = 120;
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await apiContext(request);
  if (c instanceof NextResponse) return c;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return bad("That document was not found.", 404);
  if (await limited(c, "read", 30, 600)) return bad("Too many pages at once. Wait a few minutes and try again.", 429);
  const r = await processDocument(c, id);
  return r.ok ? NextResponse.json(r) : bad(r.error, r.code === "NOT_FOUND" ? 404 : 422, r.code);
}
