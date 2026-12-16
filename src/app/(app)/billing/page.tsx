import type { Metadata } from "next";
import { CancelPlan, ChoosePlan } from "@/components/billing-ui";
import { Badge, Card, Figures, Notice, PageHead, Section } from "@/components/ui/basics";
import { first, type Query } from "@/lib/data";
import { date, money } from "@/lib/format";
import { paystackReady } from "@/lib/paystack";
import { must, requireBusiness } from "@/lib/session";
export const metadata: Metadata = { title: "Plan and billing" };
type Plan = {
  code: string;
  name: string;
  description: string;
  price_kobo: number;
  limits: Record<string, number | null>;
};
export default async function Page({ searchParams }: { searchParams: Query }) {
  const c = await requireBusiness(),
    [u, p, s, pay] = await Promise.all([
      c.db.rpc("get_usage", { b: c.business.id }),
      c.db.from("plans").select("*").order("sort"),
      c.db
        .from("subscriptions")
        .select("plan_code,status,current_period_end")
        .eq("business_id", c.business.id)
        .maybeSingle(),
      c.db
        .from("subscription_payments")
        .select("*")
        .eq("business_id", c.business.id)
        .order("created_at", { ascending: false })
        .limit(12),
    ]);
  const usage = must(u) as {
      plan: string;
      plan_name: string;
      limits: Record<string, number | null>;
      used: Record<string, number>;
    },
    plans = must(p) as Plan[],
    sub = s.data as { status: string; current_period_end: string | null } | null,
    pays = must(pay) as { id: string; amount_kobo: number; status: string; created_at: string; reference: string }[],
    ready = paystackReady();
  const lim = (k: string) =>
      usage.limits[k] == null ? "No limit" : `${usage.used[k] ?? 0} of ${usage.limits[k]} used`,
    per = (n: number | null | undefined, w: string) => (n == null ? `Unlimited ${w}` : `${n} ${w} a month`);
  return (
    <>
      <PageHead title="Plan and billing" />
      {first((await searchParams).paid) && (
        <Notice tone="navy" className="mb-5">
          Thank you. Your plan updates as soon as Paystack confirms the payment, usually within a minute.
        </Notice>
      )}
      {sub?.status === "past_due" && usage.plan !== "free" && (
        <Notice tone="bad" className="mb-5">
          Your last payment did not go through. Your plan ends on {date(sub.current_period_end)} unless you pay again.
        </Notice>
      )}
      <Card className="max-w-xl">
        <h2 className="text-lg font-bold">{usage.plan_name} plan</h2>
        <Figures
          currency="NGN"
          rows={[
            { label: "Scans this month", value: lim("scans") },
            { label: "Questions with AI wording this month", value: lim("questions") },
            { label: "Sales, expenses, stock, customers and downloads", value: "No limit" },
            usage.plan !== "free" && {
              label: sub?.status === "cancelled" ? "Ends on" : "Renews on",
              value: date(sub?.current_period_end),
            },
          ]}
        />
        {usage.plan !== "free" && sub?.status === "active" && c.role === "owner" && ready && (
          <CancelPlan until={date(sub.current_period_end)} />
        )}
      </Card>
      <Section title="Plans">
        {!ready && (
          <Notice className="mb-4">Online payment is not switched on yet, so plans cannot be bought here.</Notice>
        )}
        <div className="grid gap-4 md:grid-cols-3">
          {plans.map((x) => (
            <Card key={x.code} className={x.code === usage.plan ? "border-navy" : ""}>
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">{x.name}</h3>
                {x.code === usage.plan && <Badge tone="navy">Your plan</Badge>}
              </div>
              <p className="text-navy mt-1 text-2xl font-extrabold">
                {x.price_kobo ? money(x.price_kobo / 100) : "₦0"}
                {x.price_kobo > 0 && <span className="text-muted text-base font-normal"> a month</span>}
              </p>
              <p className="text-muted mt-2">{x.description}</p>
              <ul className="my-4 space-y-1.5 text-sm">
                <li>{per(x.limits.scans, "scans")}</li>
                <li>{per(x.limits.questions, "AI questions")}</li>
                <li>Unlimited records and downloads</li>
              </ul>
              {ready && c.role === "owner" && x.price_kobo > 0 && x.code !== usage.plan && (
                <ChoosePlan plan={x.code} name={x.name} />
              )}
            </Card>
          ))}
        </div>
      </Section>
      {pays.length > 0 && (
        <Section title="Payments">
          <ul className="book">
            {pays.map((x) => (
              <li key={x.id} className="border-line flex justify-between gap-4 border-b px-4 py-3 last:border-0">
                <span>
                  {date(x.created_at)}
                  <span className="text-muted block text-sm">{x.reference}</span>
                </span>
                <span className="font-bold">{money(x.amount_kobo / 100)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
