import type { Metadata } from "next";
import { GoalsForm } from "@/components/goals-form";
import { Card, Empty, PageHead, Section } from "@/components/ui/basics";
import { money, MONTH_NAMES, plural } from "@/lib/format";
import { monthStart, openDaysLeft } from "@/lib/periods";
import { must, requireBusiness } from "@/lib/session";
import type { Summary } from "@/lib/types";
export const metadata: Metadata = { title: "Goals" };
const T: Record<string, [string, (s: Summary) => number]> = {
  sales: ["Sales", (s) => s.revenue],
  expenses: ["Expenses", (s) => s.operating_expenses],
  gross_profit: ["Gross profit", (s) => s.gross_profit],
  cash_received: ["Money received from customers", (s) => s.cash_from_customers],
};
export default async function Page() {
  const c = await requireBusiness(),
    cur = c.business.currency,
    m = (v: number) => money(v, cur),
    mo = monthStart(c.today),
    [g, r] = await Promise.all([
      c.db.from("business_goals").select("metric,target").eq("business_id", c.business.id).eq("month", mo),
      c.db.rpc("report_summary", { b: c.business.id, f: mo, t: c.today }),
    ]);
  const goals = must(g) as { metric: string; target: number }[],
    s = must(r) as Summary,
    days = openDaysLeft(c.today, c.business.open_days),
    name = MONTH_NAMES[Number(mo.slice(5, 7)) - 1];
  return (
    <>
      <PageHead title="Goals" sub={`${name} ${mo.slice(0, 4)}`} />
      {goals.length ? (
        <ul className="grid gap-4 sm:grid-cols-2">
          {Object.keys(T)
            .flatMap((k) => goals.filter((x) => x.metric === k))
            .map((x) => {
              const [label, get] = T[x.metric],
                v = get(s),
                pc = Math.round((v / x.target) * 1000) / 10,
                left = Math.round((x.target - v) * 100) / 100,
                cap = x.metric === "expenses";
              return (
                <li key={x.metric}>
                  <Card>
                    <h2 className="font-bold">{label}</h2>
                    <p className="text-navy mt-1 text-2xl font-extrabold">{m(v)}</p>
                    <p className="text-muted">{cap ? `of a ${m(x.target)} limit` : `of ${m(x.target)}`}</p>
                    <div
                      role="progressbar"
                      aria-label={`${label} progress`}
                      aria-valuenow={Math.max(0, Math.min(100, pc))}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="bg-page my-3 h-3 overflow-hidden rounded-sm"
                    >
                      <div
                        className={`h-full ${cap && pc > 100 ? "bg-bad" : cap ? "bg-[#b45f06]" : "bg-good"}`}
                        style={{ width: `${Math.max(0, Math.min(100, pc))}%` }}
                      />
                    </div>
                    <p className="font-semibold">
                      {cap
                        ? left >= 0
                          ? `${pc}% used. ${m(left)} left to spend.`
                          : `${m(-left)} over your limit.`
                        : left <= 0
                          ? `Reached. ${pc}% of your target.`
                          : `${pc}% done. ${m(left)} to go.`}
                    </p>
                    {!cap && left > 0 && (
                      <p className="text-muted mt-1 text-sm">
                        {days
                          ? `You need about ${m(Math.ceil(left / days))} on each of the ${plural(days, "open day")} left, counting today.`
                          : "There are no open days left this month."}
                      </p>
                    )}
                  </Card>
                </li>
              );
            })}
        </ul>
      ) : (
        <Empty title={`No goals for ${name} yet`}>
          Set a sales target and BizMind will show your progress each day.
        </Empty>
      )}
      {c.canManage && (
        <Section title={goals.length ? "Change your goals" : "Set your goals"}>
          <GoalsForm month={mo} currency={cur} goals={Object.fromEntries(goals.map((x) => [x.metric, x.target]))} />
        </Section>
      )}
    </>
  );
}
