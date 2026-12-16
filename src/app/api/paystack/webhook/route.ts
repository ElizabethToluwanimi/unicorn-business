import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { paystackReady, validSignature } from "@/lib/paystack";
import { createServiceClient } from "@/lib/supabase/server";
// A plan changes only here: the page a customer returns to after paying proves nothing by itself.
export async function POST(request: NextRequest) {
  if (!paystackReady()) return NextResponse.json({ error: "Payments are not configured." }, { status: 503 });
  const raw = await request.text();
  if (!validSignature(raw, request.headers.get("x-paystack-signature")))
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  let e: { event?: string; data?: Record<string, unknown> };
  try {
    e = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  }
  if (!e.event || !e.data) return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  if (typeof e.data.metadata === "string") {
    try {
      e.data.metadata = JSON.parse(e.data.metadata);
    } catch {
      e.data.metadata = {};
    }
  }
  const { data, error } = await createServiceClient().rpc("apply_paystack_event", {
    event_id: createHash("sha256").update(raw).digest("hex"),
    event: e.event,
    d: e.data,
  });
  if (error) {
    console.error("[paystack]", error.message);
    return NextResponse.json({ error: "Not saved." }, { status: 500 });
  }
  if (data === "retry") return NextResponse.json({ result: data }, { status: 503 }); // Paystack will send it again
  if (data === "unmatched" || data === "amount_mismatch") console.warn("[paystack]", e.event, data);
  return NextResponse.json({ result: data });
}
