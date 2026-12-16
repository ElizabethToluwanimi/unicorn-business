import { money, plural } from "./format";
import { change } from "./periods";
import type { Summary } from "./types";
export type Status = "healthy" | "attention" | "critical" | "unknown";
export type Indicator = {
  key: string;
  title: string;
  status: Status;
  value: string;
  reason: string;
  rule: string;
  href: string;
};

/** Each indicator has one published rule. There is deliberately no combined score. */
export function businessHealth(
  now: Summary,
  before: Summary,
  customers: { active: number; repeat: number; inactive: number },
  currency: string,
  prev: string,
): Indicator[] {
  const m = (n: number) => money(n, currency),
    out: Indicator[] = [];
  const trend = (key: string, title: string, a: number, b: number, href: string, good: "up" | "down") => {
    const c = change(a, b),
      rule =
        good === "up"
          ? "Needs attention at 10% lower, critical at 30% lower."
          : "Needs attention at 20% higher, critical at 50% higher.";
    if (c === null)
      return out.push({
        key,
        title,
        status: "unknown",
        value: m(a),
        reason: `Nothing was recorded for ${prev}, so there is no trend yet.`,
        rule,
        href,
      });
    const bad = good === "up" ? -c : c,
      [w, k] = good === "up" ? [10, 30] : [20, 50];
    const status: Status = bad >= k ? "critical" : bad >= w ? "attention" : "healthy";
    out.push({
      key,
      title,
      status,
      value: m(a),
      reason:
        c === 0 ? `The same as ${prev}.` : `${Math.abs(c)}% ${c > 0 ? "higher" : "lower"} than ${prev} (${m(b)}).`,
      rule,
      href,
    });
  };
  trend("sales", "Sales", now.revenue, before.revenue, "/reports", "up");
  trend("gross_profit", "Gross profit", now.gross_profit, before.gross_profit, "/reports", "up");
  if (!now.profit_complete)
    out[out.length - 1].reason += ` ${m(now.uncosted_revenue)} of sales have no cost price and are left out.`;
  trend("expenses", "Expenses", now.operating_expenses, before.operating_expenses, "/reports", "down");
  const late = now.receivables ? now.overdue / now.receivables : 0;
  out.push({
    key: "debt",
    title: "Customer debt",
    value: m(now.receivables),
    href: "/debts",
    rule: "Needs attention when any debt is overdue, critical when half or more of it is.",
    status: now.overdue === 0 ? "healthy" : late >= 0.5 ? "critical" : "attention",
    reason: now.overdue
      ? `${m(now.overdue)} in recorded balances is overdue, from ${plural(now.overdue_customers, "customer")}.`
      : now.receivables
        ? "Nothing is past its due date."
        : "Nobody owes you money.",
  });
  out.push({
    key: "inventory",
    title: "Stock",
    value: m(now.inventory_value),
    href: "/inventory?filter=low",
    rule: "Needs attention when 1 product is low, critical at 5 or more.",
    status: now.low_stock_count === 0 ? "healthy" : now.low_stock_count >= 5 ? "critical" : "attention",
    reason: now.low_stock_count
      ? `${plural(now.low_stock_count, "product is", "products are")} at or below the low-stock level.`
      : "No product is below its low-stock level.",
  });
  const share = customers.repeat ? customers.inactive / customers.repeat : 0;
  out.push({
    key: "customers",
    title: "Customer activity",
    value: `${customers.active} active`,
    href: "/follow-ups",
    rule: "Looks at customers who have bought twice or more. Needs attention when 30% have not bought in 60 days, critical at 60%.",
    status: !customers.repeat ? "unknown" : share >= 0.6 ? "critical" : share >= 0.3 ? "attention" : "healthy",
    reason: customers.repeat
      ? `${customers.inactive} of ${plural(customers.repeat, "repeat customer")} ${customers.inactive === 1 ? "has" : "have"} not bought in 60 days.`
      : "No customer has bought twice yet.",
  });
  return out;
}
