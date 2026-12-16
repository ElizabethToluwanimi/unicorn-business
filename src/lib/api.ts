import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { getContext, type BusinessContext } from "./session";
export const bad = (error: string, status = 400, code?: string) => NextResponse.json({ error, code }, { status });
/** Signed in, has a business, and the request came from our own pages. */
export async function apiContext(request: NextRequest): Promise<BusinessContext | NextResponse> {
  if (request.method !== "GET") {
    const o = request.headers.get("origin");
    if (!o || new URL(o).host !== (request.headers.get("x-forwarded-host") ?? request.headers.get("host")))
      return bad("This request was blocked.", 403);
  }
  const c = await getContext();
  if (!c) return bad("Your session has ended. Sign in again.", 401, "SIGNED_OUT");
  if (c.suspended || !c.business) return bad("You do not have access to this business.", 403);
  return c as BusinessContext;
}
export async function limited(c: BusinessContext, action: string, max: number, seconds: number) {
  const { data } = await c.db.rpc("hit_rate_limit", { action, max_hits: max, window_seconds: seconds });
  return data === false;
}
/** The file's own first bytes decide its type, not its name or the browser's claim. */
export function sniff(b: Buffer): "image/jpeg" | "image/png" | "image/webp" | "application/pdf" | null {
  const h = b.subarray(0, 12);
  if (h.subarray(0, 3).toString("hex") === "ffd8ff") return "image/jpeg";
  if (h.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") return "image/png";
  if (h.subarray(0, 4).toString() === "RIFF" && h.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (h.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  return null;
}
