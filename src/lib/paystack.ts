import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
// All Paystack traffic goes through here. Nothing works until PAYSTACK_SECRET_KEY is set, and the billing page says so.
export const paystackReady = () => !!process.env.PAYSTACK_SECRET_KEY;
const base = () => process.env.PAYSTACK_BASE_URL || "https://api.paystack.co";
async function call<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${base()}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  const j = (await r.json().catch(() => null)) as { status?: boolean; message?: string; data?: T } | null;
  if (!r.ok || !j?.status) throw new Error(`Paystack: ${j?.message ?? r.status}`);
  return j.data as T;
}
export const startCheckout = (p: {
  email: string;
  amountKobo: number;
  planCode: string | null;
  callback: string;
  businessId: string;
  plan: string;
}) =>
  call<{ authorization_url: string; reference: string }>("/transaction/initialize", {
    email: p.email,
    amount: p.amountKobo,
    currency: "NGN",
    callback_url: p.callback,
    ...(p.planCode ? { plan: p.planCode } : {}),
    metadata: { business_id: p.businessId, plan_code: p.plan },
  });
export const stopSubscription = (code: string, token: string) =>
  call<unknown>("/subscription/disable", { code, token });
/** Paystack signs the raw body with the secret key (HMAC SHA-512). */
export function validSignature(raw: string, signature: string | null, secret = process.env.PAYSTACK_SECRET_KEY) {
  if (!signature || !secret) return false;
  const a = Buffer.from(createHmac("sha512", secret).update(raw).digest("hex")),
    b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
