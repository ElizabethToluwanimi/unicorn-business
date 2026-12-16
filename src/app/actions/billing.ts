"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { logError } from "@/lib/log";
import { paystackReady, startCheckout, stopSubscription } from "@/lib/paystack";
import { getContext } from "@/lib/session";
import { createServiceClient } from "@/lib/supabase/server";
import type { Result } from "@/lib/types";
import type { FormState } from "./account";
export async function checkout(_: FormState, f: FormData): Promise<FormState> {
  const c = await getContext();
  if (!c?.business || c.role !== "owner") return { error: "Only the owner can change the plan." };
  if (!paystackReady()) return { error: "Online payment is not switched on yet. Contact support to change your plan." };
  const { data: p } = await c.db
    .from("plans")
    .select("*")
    .eq("code", String(f.get("plan")))
    .maybeSingle();
  if (!p || !p.price_kobo) return { error: "That plan is not available." };
  const h = await headers(),
    site =
      process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ??
      `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  let url: string;
  try {
    url = (
      await startCheckout({
        email: c.user.email!,
        amountKobo: p.price_kobo,
        planCode: p.paystack_plan_code,
        callback: `${site}/billing?paid=1`,
        businessId: c.business.id,
        plan: p.code,
      })
    ).authorization_url;
  } catch (e) {
    await logError(c.db, "paystack", (e as Error).message);
    return { error: "Paystack did not respond. You have not been charged. Try again." };
  }
  redirect(url);
}
export async function cancelPlan(): Promise<Result<null>> {
  const c = await getContext();
  if (!c?.business || c.role !== "owner") return { ok: false, error: "Only the owner can change the plan." };
  if (!paystackReady()) return { ok: false, error: "Online payment is not switched on yet. Contact support." };
  const { data: s } = await createServiceClient()
    .from("subscriptions")
    .select("paystack_subscription_code,paystack_email_token")
    .eq("business_id", c.business.id)
    .maybeSingle();
  if (!s?.paystack_subscription_code || !s.paystack_email_token)
    return { ok: false, error: "There is no automatic renewal to cancel. Your plan ends by itself on the date shown." };
  try {
    await stopSubscription(s.paystack_subscription_code, s.paystack_email_token);
    return { ok: true, data: null };
  } catch (e) {
    await logError(c.db, "paystack", (e as Error).message);
    return { ok: false, error: "Paystack did not respond. Your plan has not changed. Try again." };
  }
}
