import { date, money, MONTH_NAMES, plural, qty } from "../format";
import { change, diffDays, monthPeriod, resolvePeriod, addDays, type Period } from "../periods";
import type { Customer, Debt, ExpenseRow, Product, ProductRow, Summary } from "../types";

// Ask My Business. Figures come only from the database functions below; nothing here or in the AI layer invents a number.
export const INTENTS = [
  "sales",
  "expenses",
  "expense_category",
  "debts",
  "top_products",
  "top_profit",
  "expense_change",
  "sales_change",
  "performance",
  "inactive_customers",
  "stock",
  "restock",
  "cash",
  "customer",
] as const;
export type Intent = (typeof INTENTS)[number];
export type Plan = { intent: Intent; period: Period; category?: string; product?: string; customer?: string };
export type Fact = { label: string; value: string; href?: string };
export type Answer = {
  intent: Intent;
  period: string | null;
  text: string;
  facts: Fact[];
  notes: string[];
  href?: string;
};
export interface Source {
  currency: string;
  today: string;
  summary(p: { from: string; to: string }): Promise<Summary>;
  products(p: { from: string; to: string }): Promise<ProductRow[]>;
  expenses(p: { from: string; to: string }): Promise<ExpenseRow[]>;
  debts(): Promise<Debt[]>;
  customers(): Promise<Customer[]>;
  stock(): Promise<Product[]>;
}

const CATEGORY_WORDS: [RegExp, string][] = [
  [/transport\w*|fare/, "Transport"],
  [/\brent\b/, "Rent"],
  [/electric\w*|nepa|light bill|fuel|diesel/, "Electricity"],
  [/staff|salar\w*|wages?/, "Staff"],
  [/advert\w*|marketing/, "Advertising"],
  [/deliver\w*|dispatch|waybill/, "Delivery"],
  [/supplies/, "Supplies"],
  [/internet|data|airtime/, "Internet"],
  [/maintenance|repairs?/, "Maintenance"],
];
const esc = (s: string) => s.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const named = (q: string, names: string[]) =>
  names
    .filter((n) => n.length > 1 && new RegExp(`(^|\\W)${esc(n)}(s|es)?(\\W|$)`).test(q))
    .sort((a, b) => b.length - a.length)[0];

export function findPeriod(q: string, today: string): Period | null {
  const key = /\btoday\b/.test(q)
    ? "today"
    : /\byesterday\b/.test(q)
      ? "yesterday"
      : /last week|past week/.test(q)
        ? "last_week"
        : /this week/.test(q)
          ? "week"
          : /last month|previous month/.test(q)
            ? "last_month"
            : /this month/.test(q)
              ? "month"
              : /this year/.test(q)
                ? "year"
                : null;
  if (key) return resolvePeriod({ period: key }, today);
  const days = q.match(/(?:last|past) (\d{1,3}) days?/);
  if (days)
    return resolvePeriod({ period: "custom", from: addDays(today, 1 - Math.max(1, +days[1])), to: today }, today);
  const i = MONTH_NAMES.findIndex((m) =>
    new RegExp(
      m === "May"
        ? "\\b(in|for|during|of|since) may\\b"
        : `\\b${m.toLowerCase()}\\b|\\b(in|for|during) ${m.slice(0, 3).toLowerCase()}\\b`,
    ).test(q),
  );
  if (i >= 0) {
    const y = q.match(/\b(20\d\d)\b/)?.[1];
    let s = `${y ?? today.slice(0, 4)}-${String(i + 1).padStart(2, "0")}-01`;
    if (!y && s > today) s = `${+today.slice(0, 4) - 1}${s.slice(4)}`;
    const p = monthPeriod(s);
    return s.slice(0, 7) === today.slice(0, 7) ? resolvePeriod({ period: "month" }, today) : p;
  }
  return null;
}
/** Plain-language rules. Returns null when the question is not recognised, so the AI (if connected) can pick an intent instead. */
export function planQuestion(
  question: string,
  names: { products: string[]; customers: string[] },
  today: string,
): Plan | null {
  const q = question
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[?!.]+$/, "");
  const period = findPeriod(q, today) ?? resolvePeriod({ period: "month" }, today);
  const cat = CATEGORY_WORDS.find(([r]) => r.test(q))?.[1];
  const customer = named(q, names.customers),
    product = named(q, names.products);
  const P = (intent: Intent, x: Partial<Plan> = {}): Plan => ({ intent, period, ...x });
  const why = /\bwhy\b|increase|decrease|go(ne|ing)? (up|down)|higher|lower|drop|rise|risen|compare/.test(q);
  if (/restock|reorder|running (low|out)|low (on|in) stock|low stock|buy more/.test(q)) return P("restock");
  if (
    /haven'?t (bought|purchased|come|ordered|shopped)|not (bought|purchased)|inactive|stopped (buying|coming)|lost customers|(has|have) not (bought|purchased)/.test(
      q,
    )
  )
    return P("inactive_customers");
  if (customer && /\b(owes?|owing|debt|balance|bought|buy|paid|purchased?|spent|about)\b/.test(q))
    return P("customer", { customer });
  if (/owes? me|who.*(ow(e|es|ing))|debtors?|debts?|outstanding|unpaid|overdue|owed to me|receivable/.test(q))
    return P("debts");
  if (/profit|margin/.test(q) && /which|what product|most|highest|best|top/.test(q)) return P("top_profit");
  if (
    /(which|what|best|top|most).*(product|item|goods|sells?|selling|sold)|best ?sellers?/.test(q) &&
    !/how much/.test(q)
  )
    return P("top_products");
  if (/\bstock\b|inventory|how many .*(left|have|remain)|in (the )?(shop|store)/.test(q))
    return P("stock", { product });
  if (/expens\w*|spend|spent|spending|costs?\b/.test(q))
    return why ? P("expense_change") : cat ? P("expense_category", { category: cat }) : P("expenses");
  if (cat && /how much|what did/.test(q)) return P("expense_category", { category: cat });
  if (/cash|money (came|went|received|in|out)|receive/.test(q)) return P("cash");
  if (/sales?\b|sell|sold|revenue|turnover/.test(q)) return why ? P("sales_change") : P("sales");
  if (
    /perform|how (is|was|did|are) (my|the|we|business)|doing|profit|made|make\b|earn|gain|loss|losing|summary|report|advice/.test(
      q,
    )
  )
    return P("performance");
  return null;
}

const list = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
export async function answerPlan(plan: Plan, src: Source): Promise<Answer> {
  const m = (v: number) => money(v, src.currency),
    { period: p } = plan,
    span = p.from === p.to ? date(p.from) : `${date(p.from)} to ${date(p.to)}`;
  const when = `${p.label} (${span})`,
    notes: string[] = [];
  const range = `from=${p.from}&to=${p.to}`;
  const facts: Fact[] = [];
  const add = (label: string, value: string, href?: string) => facts.push({ label, value, href });
  const done = (text: string, x: Partial<Answer> = {}): Answer => ({
    intent: plan.intent,
    period: when,
    text,
    facts,
    notes,
    ...x,
  });
  const incomplete = (s: Summary) => {
    if (!s.profit_complete)
      notes.push(
        `${m(s.uncosted_revenue)} of sales have no recorded cost, so they are left out of gross profit. Add cost prices to complete it.`,
      );
  };
  const vs = (now: number, before: number) => {
    const c = change(now, before);
    return c === null
      ? `Nothing was recorded for ${p.prev.label}, so there is no comparison.`
      : c === 0
        ? `That is the same as ${p.prev.label}.`
        : `That is ${Math.abs(c)}% ${c > 0 ? "more" : "less"} than ${p.prev.label} (${m(before)}).`;
  };

  switch (plan.intent) {
    case "sales": {
      const s = await src.summary(p),
        b = await src.summary(p.prev);
      add("Recorded sales", m(s.revenue), `/activity?type=all_sales&${range}`);
      add("Number of sales", String(s.sale_count));
      add("Received from customers", m(s.cash_from_customers));
      if (s.refunds) add("Refunds already taken off", m(s.refunds), `/activity?type=refund&${range}`);
      if (!s.sale_count && !s.revenue) return done(`No sales are recorded for ${when}.`);
      return done(
        `Your recorded sales for ${when} are ${m(s.revenue)}, from ${plural(s.sale_count, "sale")}. ${vs(s.revenue, b.revenue)} Sales include goods sold on credit. The money you actually received from customers was ${m(s.cash_from_customers)}.`,
      );
    }
    case "expenses": {
      const e = await src.expenses(p),
        s = await src.summary(p);
      e.slice(0, 5).forEach((x) =>
        add(x.category, m(x.amount), `/activity?type=expense&${range}&q=${encodeURIComponent(x.category)}`),
      );
      if (!e.length) return done(`No expenses are recorded for ${when}.`);
      notes.push("Money spent on stock is not counted as an expense. It becomes a cost when the goods are sold.");
      return done(
        `You recorded ${m(s.operating_expenses)} in expenses for ${when}. The biggest ${e.length === 1 ? "is" : "are"} ${list(e.slice(0, 3).map((x) => `${x.category} at ${m(x.amount)}`))}.`,
      );
    }
    case "expense_category": {
      const now = (await src.expenses(p)).find((x) => x.category === plan.category),
        b = (await src.expenses(p.prev)).find((x) => x.category === plan.category);
      add(`${plan.category}, ${p.label.toLowerCase()}`, m(now?.amount ?? 0), `/activity?type=expense&${range}`);
      add(`${plan.category}, ${p.prev.label}`, m(b?.amount ?? 0));
      return done(
        now
          ? `You recorded ${m(now.amount)} for ${plan.category} in ${when}, across ${plural(now.count, "entry", "entries")}. ${vs(now.amount, b?.amount ?? 0)}`
          : `No ${plan.category} expenses are recorded for ${when}.`,
      );
    }
    case "debts": {
      const d = (await src.debts()).filter((x) => x.outstanding > 0);
      const by = new Map<string, { name: string; id: string; owed: number; late: number }>();
      for (const x of d) {
        const r = by.get(x.customer_id) ?? { name: x.customer_name, id: x.customer_id, owed: 0, late: 0 };
        r.owed += x.outstanding;
        if (x.status === "overdue") r.late += x.outstanding;
        by.set(x.customer_id, r);
      }
      const rows = [...by.values()].sort((a, b) => b.owed - a.owed),
        tot = rows.reduce((a, r) => a + r.owed, 0),
        late = rows.reduce((a, r) => a + r.late, 0);
      rows.slice(0, 6).forEach((r) => add(r.late ? `${r.name} (overdue)` : r.name, m(r.owed), `/customers/${r.id}`));
      if (!rows.length) return done("Nobody owes you money, going by your records.", { period: "Right now" });
      const undated = d.filter((x) => !x.due_date).length;
      if (undated)
        notes.push(
          `${plural(undated, "debt has", "debts have")} no due date, so BizMind cannot tell whether ${undated === 1 ? "it is" : "they are"} late.`,
        );
      return done(
        `${plural(rows.length, "customer owes", "customers owe")} you ${m(tot)} in total. ${list(rows.slice(0, 3).map((r) => `${r.name} owes ${m(r.owed)}`))}. ${late ? `${m(late)} is past its due date.` : "None of it is past a due date."}`,
        { period: "Right now", href: "/debts" },
      );
    }
    case "top_products": {
      const r = (await src.products(p)).filter((x) => x.quantity > 0);
      if (!r.length) return done(`No products were sold in ${when}.`);
      const q = [...r].sort((a, b) => b.quantity - a.quantity)[0];
      r.slice(0, 5).forEach((x) =>
        add(
          x.name,
          `${m(x.revenue)}, ${qty(x.quantity)} sold`,
          x.product_id ? `/inventory/${x.product_id}` : undefined,
        ),
      );
      return done(
        `${r[0].name} brought in the most money in ${when}: ${m(r[0].revenue)} from ${qty(r[0].quantity)} sold.${q.name !== r[0].name ? ` By quantity, ${q.name} sold the most, at ${qty(q.quantity)}.` : " It also sold the most by quantity."}`,
      );
    }
    case "top_profit": {
      const all = (await src.products(p)).filter((x) => x.quantity > 0),
        r = all.filter((x) => x.gross_profit !== null).sort((a, b) => b.gross_profit! - a.gross_profit!),
        miss = all.filter((x) => x.gross_profit === null);
      if (miss.length)
        notes.push(
          `${plural(miss.length, "product has", "products have")} no cost price and cannot be ranked: ${list(miss.slice(0, 3).map((x) => x.name))}.`,
        );
      if (!r.length)
        return done(
          all.length
            ? "None of the products you sold have a cost price, so profit cannot be worked out yet."
            : `No products were sold in ${when}.`,
        );
      r.slice(0, 5).forEach((x) =>
        add(x.name, m(x.gross_profit!), x.product_id ? `/inventory/${x.product_id}` : undefined),
      );
      return done(
        `${r[0].name} gave you the highest gross profit in ${when}: ${m(r[0].gross_profit!)} on sales of ${m(r[0].revenue)}. Gross profit is the selling price minus what the goods cost you.`,
      );
    }
    case "expense_change": {
      const [a, b] = [await src.expenses(p), await src.expenses(p.prev)];
      const ta = a.reduce((n, x) => n + x.amount, 0),
        tb = b.reduce((n, x) => n + x.amount, 0);
      const diff = [...new Set([...a, ...b].map((x) => x.category))]
        .map((c) => ({
          c,
          now: a.find((x) => x.category === c)?.amount ?? 0,
          was: b.find((x) => x.category === c)?.amount ?? 0,
        }))
        .map((x) => ({ ...x, d: x.now - x.was }))
        .sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
      add(`Expenses, ${p.label.toLowerCase()}`, m(ta), `/activity?type=expense&${range}`);
      add(`Expenses, ${p.prev.label}`, m(tb));
      diff.slice(0, 4).forEach((x) => add(x.c, `${m(x.was)} before, ${m(x.now)} now`));
      if (!tb)
        return done(
          `You recorded ${m(ta)} in expenses for ${when}. Nothing was recorded for ${p.prev.label}, so there is nothing to compare it with.`,
        );
      const up = ta > tb,
        movers = diff.filter((x) => (up ? x.d > 0 : x.d < 0)).slice(0, 2);
      notes.push("This shows which categories changed. Your records do not say why.");
      return done(
        ta === tb
          ? `Your expenses for ${when} are the same as ${p.prev.label}: ${m(ta)}.`
          : `Your expenses ${up ? "rose" : "fell"} from ${m(tb)} in ${p.prev.label} to ${m(ta)} in ${when}. The biggest ${up ? "increase" : "reduction"} came from ${list(movers.map((x) => `${x.c} (${m(x.was)} to ${m(x.now)})`))}.`,
      );
    }
    case "sales_change": {
      const [a, b] = [await src.summary(p), await src.summary(p.prev)],
        [pa, pb] = [await src.products(p), await src.products(p.prev)];
      add(`Sales, ${p.label.toLowerCase()}`, m(a.revenue), `/activity?type=all_sales&${range}`);
      add(`Sales, ${p.prev.label}`, m(b.revenue));
      add("Number of sales", `${b.sale_count} before, ${a.sale_count} now`);
      if (!b.revenue)
        return done(
          `Your recorded sales for ${when} are ${m(a.revenue)}. Nothing was recorded for ${p.prev.label}, so there is nothing to compare.`,
        );
      const up = a.revenue >= b.revenue;
      const d = [...new Set([...pa, ...pb].map((x) => x.name))]
        .map((n) => ({
          n,
          was: pb.find((x) => x.name === n)?.revenue ?? 0,
          now: pa.find((x) => x.name === n)?.revenue ?? 0,
        }))
        .sort((x, y) => (up ? y.now - y.was - (x.now - x.was) : x.now - x.was - (y.now - y.was)))[0];
      if (d) add(d.n, `${m(d.was)} before, ${m(d.now)} now`);
      notes.push("This shows what changed. Your records do not say why customers bought more or less.");
      return done(
        `Your recorded sales went from ${m(b.revenue)} in ${p.prev.label} to ${m(a.revenue)} in ${when}. ${d && d.now !== d.was ? `The biggest change was ${d.n}, from ${m(d.was)} to ${m(d.now)}.` : ""}`.trim(),
      );
    }
    case "performance": {
      const s = await src.summary(p),
        e = await src.expenses(p),
        b = await src.summary(p.prev);
      add("Sales", m(s.revenue), `/activity?type=all_sales&${range}`);
      add("Cost of goods sold", m(s.cogs));
      add("Estimated gross profit", m(s.gross_profit));
      add("Expenses", m(s.operating_expenses), `/activity?type=expense&${range}`);
      add("Estimated operating result", m(s.operating_result));
      add("Customers owe you (right now)", m(s.receivables), "/debts");
      incomplete(s);
      notes.push("Profit is an estimate. It is only as complete as the costs and expenses you have recorded.");
      if (!s.transaction_count) return done(`Nothing is recorded for ${when} yet.`);
      return done(
        `For ${when}, your recorded sales are ${m(s.revenue)}. Your recorded cost of goods sold is ${m(s.cogs)}, giving an estimated gross profit of ${m(s.gross_profit)}. After ${m(s.operating_expenses)} of expenses, your estimated operating result is ${m(s.operating_result)}.${e[0] ? ` Your largest recorded expense is ${e[0].category}, at ${m(e[0].amount)}.` : ""} Sales: ${vs(s.revenue, b.revenue).replace(/^That is/, "this is")}`,
        { href: `/reports?period=custom&${range}` },
      );
    }
    case "inactive_customers": {
      const c = (await src.customers())
        .filter((x) => x.last_purchase && diffDays(x.last_purchase, src.today) > 60)
        .sort((a, b) => b.total_purchases - a.total_purchases);
      c.slice(0, 6).forEach((x) => add(x.name, `Last bought ${date(x.last_purchase)}`, `/customers/${x.id}`));
      return done(
        c.length
          ? `${plural(c.length, "customer has", "customers have")} not bought in the last 60 days. The ones who spent the most before are ${list(c.slice(0, 3).map((x) => `${x.name} (last bought ${date(x.last_purchase)})`))}.`
          : "Every customer with a recorded purchase has bought in the last 60 days.",
        { period: "Right now", href: "/follow-ups" },
      );
    }
    case "stock": {
      const all = (await src.stock()).filter((x) => !x.is_service);
      if (plan.product) {
        const x = all.find((y) => y.name.toLowerCase() === plan.product!.toLowerCase());
        if (x) {
          add(x.name, `${qty(x.stock_qty)} in stock`, `/inventory/${x.id}`);
          if (x.stock_value !== null) add("Value at cost", m(x.stock_value));
          return done(
            `You have ${qty(x.stock_qty)} of ${x.name} in stock${x.is_low ? ", which is at or below your low-stock level" : ""}.`,
            { period: "Right now" },
          );
        }
      }
      const s = await src.summary(p);
      const v = [...all].sort((a, b) => (b.stock_value ?? 0) - (a.stock_value ?? 0));
      v.slice(0, 5).forEach((x) => add(x.name, `${qty(x.stock_qty)} in stock`, `/inventory/${x.id}`));
      if (s.products_missing_cost)
        notes.push(
          `${plural(s.products_missing_cost, "product has", "products have")} no cost price, so the stock value is incomplete.`,
        );
      return done(
        all.length
          ? `You keep ${plural(all.length, "product")} in stock, worth ${m(s.inventory_value)} at cost.${s.low_stock_count ? ` ${plural(s.low_stock_count, "product is", "products are")} running low.` : ""}`
          : "You have not added any products yet.",
        { period: "Right now", href: "/inventory" },
      );
    }
    case "restock": {
      const low = (await src.stock()).filter((x) => x.is_low),
        from = addDays(src.today, -29),
        sold = await src.products({ from, to: src.today });
      const rows = low
        .map((x) => ({ x, n: sold.find((y) => y.product_id === x.id)?.quantity ?? 0 }))
        .sort((a, b) => b.n - a.n);
      rows
        .slice(0, 6)
        .forEach(({ x, n }) =>
          add(x.name, `${qty(x.stock_qty)} left, ${qty(n)} sold in 30 days`, `/inventory/${x.id}`),
        );
      if (!low.length) notes.push("Products only count as low when you set a low-stock level for them.");
      return done(
        low.length
          ? `${plural(low.length, "product is", "products are")} at or below the low-stock level you set. ${
              rows[0].n > 0
                ? `Start with ${list(
                    rows
                      .filter((r) => r.n > 0)
                      .slice(0, 3)
                      .map((r) => `${r.x.name} (${qty(r.x.stock_qty)} left, ${qty(r.n)} sold in the last 30 days)`),
                  )}.`
                : "None of them sold in the last 30 days, so there may be no hurry."
            }`
          : "No product is at its low-stock level right now.",
        { period: "Right now", href: "/inventory?filter=low" },
      );
    }
    case "cash": {
      const s = await src.summary(p);
      add("Money received", m(s.cash_in));
      add("Money paid out", m(s.cash_out));
      add("Difference", m(s.net_cash));
      add("Spent on stock", m(s.stock_purchases));
      notes.push("This is money that moved, not profit. Credit sales are not here until the customer pays.");
      return done(
        `In ${when} you received ${m(s.cash_in)} and paid out ${m(s.cash_out)}, a difference of ${m(s.net_cash)}.`,
      );
    }
    case "customer": {
      const c = (await src.customers()).find((x) => x.name.toLowerCase() === plan.customer!.toLowerCase());
      if (!c) return done(`No customer called ${plan.customer} was found.`, { period: null });
      add("Owes you", m(c.outstanding), `/customers/${c.id}`);
      add("Total bought", m(c.total_purchases));
      add("Total paid", m(c.total_paid));
      if (c.last_purchase) add("Last purchase", date(c.last_purchase));
      return done(
        `${c.name} has bought ${m(c.total_purchases)} of goods across ${plural(c.sale_count, "sale")} and paid ${m(c.total_paid)}. ${c.outstanding ? `They owe you ${m(c.outstanding)}${c.overdue ? `, of which ${m(c.overdue)} is overdue` : ""}.` : "They do not owe you anything."}`,
        { period: "All records", href: `/customers/${c.id}` },
      );
    }
  }
}

/** Every number in an AI rewrite must already appear in the verified answer. If one does not, the rewrite is thrown away. */
export function numbersAreVerified(rewrite: string, verified: Answer): boolean {
  const nums = (s: string) =>
    (s.match(/\d[\d,]*(?:\.\d+)?\s*(?:%|k\b|m\b|million|thousand|billion)?/gi) ?? []).map((x) =>
      x.replace(/[,\s]/g, "").toLowerCase().replace(/\.0+$/, ""),
    );
  const ok = new Set(
    nums(
      [
        verified.text,
        verified.period ?? "",
        ...verified.notes,
        ...verified.facts.flatMap((f) => [f.label, f.value]),
      ].join(" \n "),
    ),
  );
  return nums(rewrite).every((n) => ok.has(n));
}
