import type { Metadata } from "next";
import Link from "next/link";
import { RankedBars, TrendChart } from "@/components/charts";
import { PeriodPicker } from "@/components/period-picker";
import { Card, Empty, Figures, Notice, PageHead, Section } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { first, type Query } from "@/lib/data";
import { money, plural, qty } from "@/lib/format";
import { bucketFor, change, resolvePeriod } from "@/lib/periods";
import { must, requireBusiness } from "@/lib/session";
import type { ExpenseRow, ProductRow, SeriesPoint, Summary } from "@/lib/types";
export const metadata: Metadata = { title: "Reports" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const c = await requireBusiness(),
    q = await searchParams,
    b = c.business.id,
    cur = c.business.currency,
    m = (v: number) => money(v, cur),
    p = resolvePeriod({ period: first(q.period), from: first(q.from), to: first(q.to) }, c.today),
    bucket = bucketFor(p.from, p.to);
  const [s, o, series, products, expenses] = (
    await Promise.all([
      c.db.rpc("report_summary", { b, f: p.from, t: p.to }),
      c.db.rpc("report_summary", { b, f: p.prev.from, t: p.prev.to }),
      c.db.rpc("report_series", { b, f: p.from, t: p.to, bucket }),
      c.db.rpc("report_products", { b, f: p.from, t: p.to }),
      c.db.rpc("report_expenses", { b, f: p.from, t: p.to }),
    ])
  ).map((r) => must(r)) as [Summary, Summary, SeriesPoint[], ProductRow[], ExpenseRow[]];
  const vs = (a: number, z: number) => {
    const x = change(a, z);
    return x === null
      ? undefined
      : `${x === 0 ? "Same as" : `${Math.abs(x)}% ${x > 0 ? "more" : "less"} than`} ${p.prev.label}`;
  };
  return (
    <>
      <PageHead title="Reports" sub={p.label}>
        <Button asChild size="sm" variant="outline">
          <Link href={`/export?from=${p.from}&to=${p.to}`}>Download this period</Link>
        </Button>
      </PageHead>
      <PeriodPicker value={p.key} from={p.from} to={p.to} today={c.today} />
      {!s.transaction_count ? (
        <div className="mt-5">
          <Empty title="Nothing recorded in this period">Choose another period, or record what happened.</Empty>
        </div>
      ) : (
        <>
          <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
            <Card>
              <h2 className="text-lg font-bold">Did you make a profit?</h2>
              <Figures
                currency={cur}
                rows={[
                  { label: "Sales", value: s.revenue, note: vs(s.revenue, o.revenue) },
                  { label: "What those goods cost you", value: -s.cogs },
                  {
                    label: "Estimated gross profit",
                    value: s.gross_profit,
                    strong: true,
                    tone: s.gross_profit < 0 ? "bad" : undefined,
                    note: s.profit_complete
                      ? undefined
                      : `Leaves out ${m(s.uncosted_revenue)} of sales with no cost price`,
                  },
                  {
                    label: "Expenses",
                    value: -s.operating_expenses,
                    note: vs(s.operating_expenses, o.operating_expenses),
                  },
                  {
                    label: "Estimated operating result",
                    value: s.operating_result,
                    strong: true,
                    tone: s.operating_result < 0 ? "bad" : "good",
                  },
                  s.other_income > 0 && { label: "Other income", value: s.other_income, note: "Not included above" },
                  s.tax_collected > 0 && {
                    label: "Tax collected",
                    value: s.tax_collected,
                    note: "Not included in sales",
                  },
                ]}
              />
              {!s.profit_complete && (
                <Notice tone="warn" className="mt-3">
                  Some items have no cost price, so this result is not complete.{" "}
                  <Link className="font-semibold underline" href="/inventory?filter=nocost">
                    Add cost prices
                  </Link>
                </Notice>
              )}
              <p className="text-muted mt-3 text-sm">An estimate, based only on what you have recorded.</p>
            </Card>
            <Card>
              <h2 className="text-lg font-bold">Where did the money go?</h2>
              <Figures
                currency={cur}
                rows={[
                  { label: "Received from customers", value: s.cash_from_customers },
                  s.other_income > 0 && { label: "Other income", value: s.other_income },
                  { label: "Total received", value: s.cash_in, strong: true },
                  { label: "Paid out", value: -s.cash_out, note: "Expenses, stock and cash refunds" },
                  { label: "Difference", value: s.net_cash, strong: true, tone: s.net_cash < 0 ? "bad" : "good" },
                  {
                    label: "Stock you bought",
                    value: s.stock_purchases,
                    note: "Becomes a cost when the goods are sold, not before",
                  },
                ]}
              />
              <p className="text-muted mt-3 text-sm">
                This is money that moved. It can differ from profit because of credit sales and stock.
              </p>
            </Card>
            <Card>
              <h2 className="font-bold">Sales</h2>
              <TrendChart data={series} metric="sales" currency={cur} bucket={bucket} />
            </Card>
            <Card>
              <h2 className="font-bold">Estimated gross profit</h2>
              <TrendChart data={series} metric="gross_profit" currency={cur} bucket={bucket} />
            </Card>
          </div>
          <Section title="What you sold">
            {products.length ? (
              <div className="border-line overflow-x-auto rounded-xl border bg-white">
                <table className="w-full min-w-[34rem] text-left">
                  <thead className="border-line text-muted border-b text-sm">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Product</th>
                      <th className="px-3 py-3 text-right font-semibold">Sold</th>
                      <th className="px-3 py-3 text-right font-semibold">Sales</th>
                      <th className="px-4 py-3 text-right font-semibold">Gross profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {products.slice(0, 50).map((x) => (
                      <tr key={x.product_id ?? x.name} className="border-line border-b last:border-0">
                        <td className="px-4 py-3">
                          {x.product_id ? (
                            <Link className="text-link font-semibold" href={`/inventory/${x.product_id}`}>
                              {x.name}
                            </Link>
                          ) : (
                            x.name
                          )}
                          <span className="text-muted block text-sm">{x.category}</span>
                        </td>
                        <td className="px-3 py-3 text-right">{qty(x.quantity)}</td>
                        <td className="px-3 py-3 text-right font-semibold">{m(x.revenue)}</td>
                        <td className="px-4 py-3 text-right">
                          {x.gross_profit === null ? (
                            <span className="text-muted">No cost price</span>
                          ) : (
                            m(x.gross_profit)
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="No sales in this period" />
            )}
          </Section>
          <Section title="What you spent on">
            {expenses.length ? (
              <Card>
                <RankedBars
                  currency={cur}
                  color="#b45f06"
                  rows={expenses.map((e) => ({
                    name: e.category,
                    value: e.amount,
                    note: plural(e.count, "entry", "entries"),
                  }))}
                />
              </Card>
            ) : (
              <Empty title="No expenses in this period" />
            )}
          </Section>
        </>
      )}
    </>
  );
}
