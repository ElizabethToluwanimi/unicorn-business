import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  Bell,
  Camera,
  ChevronRight,
  FileText,
  Info,
  Package,
  ShoppingBag,
  UserPlus,
  Wallet,
} from "lucide-react";
import { RankedBars, TrendChart } from "@/components/charts";
import { PeriodPicker } from "@/components/period-picker";
import { TxnList } from "@/components/txn-list";
import { Card, Empty, Figures, Section } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { first, type Query } from "@/lib/data";
import { money } from "@/lib/format";
import { bucketFor, change, resolvePeriod } from "@/lib/periods";
import { must, requireBusiness } from "@/lib/session";
import type { ProductRow, SeriesPoint, Summary, TxnRow } from "@/lib/types";
import { logError } from "@/lib/log";
export const metadata: Metadata = { title: "Home" };
const Quick = ({ href, icon: I, children }: { href: string; icon: typeof Camera; children: React.ReactNode }) => (
  <Link
    href={href}
    className="border-line text-navy hover:border-navy flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl border bg-white px-1 text-center text-sm leading-tight font-semibold"
  >
    <I className="size-5" aria-hidden />
    {children}
  </Link>
);
export default async function Page({ searchParams }: { searchParams: Query }) {
  const c = await requireBusiness(),
    q = await searchParams,
    b = c.business.id,
    cur = c.business.currency,
    m = (v: number) => money(v, cur);
  const p = resolvePeriod({ period: first(q.period), from: first(q.from), to: first(q.to) }, c.today, "month"),
    bucket = bucketFor(p.from, p.to);
  const { error: alertError } = await c.db.rpc("refresh_alerts", { b });
  if (alertError) await logError(c.db, "alerts", alertError.message);
  const [today, now, before, series, products, recent, alerts] = (
    await Promise.all([
      c.db.rpc("report_summary", { b, f: c.today, t: c.today }),
      c.db.rpc("report_summary", { b, f: p.from, t: p.to }),
      c.db.rpc("report_summary", { b, f: p.prev.from, t: p.prev.to }),
      c.db.rpc("report_series", { b, f: p.from, t: p.to, bucket }),
      c.db.rpc("report_products", { b, f: p.from, t: p.to }),
      c.db.rpc("search_transactions", { b, q: { voided: false }, lim: 5, off: 0 }),
      c.db
        .from("notifications")
        .select("id,title,body,href,severity,read_at")
        .eq("business_id", b)
        .is("resolved_at", null)
        .order("severity")
        .order("updated_at", { ascending: false })
        .limit(4),
    ])
  ).map((r) => must(r as { data: unknown; error: null })) as [
    Summary,
    Summary,
    Summary,
    SeriesPoint[],
    ProductRow[],
    { rows: TxnRow[] },
    { id: string; title: string; body: string; href: string | null; severity: string; read_at: string | null }[],
  ];
  const cmp = (a: number, z: number) => {
    const x = change(a, z);
    return x === null
      ? undefined
      : x === 0
        ? `Same as ${p.prev.label}`
        : `${Math.abs(x)}% ${x > 0 ? "more" : "less"} than ${p.prev.label}`;
  };
  const cats = [
    ...products.reduce((a, x) => a.set(x.category, (a.get(x.category) ?? 0) + x.revenue), new Map<string, number>()),
  ]
    .filter(([, v]) => v > 0)
    .sort((a, z) => z[1] - a[1]);
  const unread = alerts.filter((a) => !a.read_at).length;
  const empty = !recent.rows.length;
  return (
    <>
      <header className="mb-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-navy truncate text-2xl font-extrabold tracking-tight">{c.business.name}</h1>
          <p className="text-muted">
            {new Date(`${c.today}T12:00:00Z`).toLocaleDateString("en-GB", {
              weekday: "long",
              day: "numeric",
              month: "long",
              timeZone: "UTC",
            })}
          </p>
        </div>
        <Link
          href="/alerts"
          aria-label={unread ? `Alerts, ${unread} new` : "Alerts"}
          className="border-line text-navy relative flex size-12 shrink-0 items-center justify-center rounded-full border bg-white"
        >
          <Bell className="size-5" />
          {unread > 0 && (
            <span className="bg-bad absolute -top-0.5 -right-0.5 flex size-5 items-center justify-center rounded-full text-xs font-bold text-white">
              {unread}
            </span>
          )}
        </Link>
      </header>
      <section aria-label="Today" className="bg-navy rounded-xl px-5 pt-5 pb-2 text-white">
        <div className="grid gap-x-8 sm:grid-cols-2">
          <div className="pb-4">
            <h2 className="text-[#b9c7de]">Sold today</h2>
            <p className="mt-1 text-[2.5rem] leading-none font-extrabold tracking-tight">{m(today.revenue)}</p>
          </div>
          <dl className="[&_dd]:font-bold [&_dt]:text-[#cdd8ea] [&>div]:flex [&>div]:items-baseline [&>div]:justify-between [&>div]:gap-4 [&>div]:border-t [&>div]:border-white/20 [&>div]:py-2.5 sm:[&>div:first-child]:border-t-0">
            <div>
              <dt>Expenses today</dt>
              <dd>{m(today.operating_expenses)}</dd>
            </div>
            <div>
              <dt>Estimated gross profit{!today.profit_complete && " (some costs missing)"}</dt>
              <dd>{m(today.gross_profit)}</dd>
            </div>
            <div>
              <dt>Transactions today</dt>
              <dd>{today.transaction_count}</dd>
            </div>
          </dl>
        </div>
        <dl className="grid grid-cols-2 border-t-[3px] border-double border-[#7f9cc9]">
          <div className="border-r border-white/20 py-3 pr-3">
            <dt className="text-sm text-[#cdd8ea]">Customers owe you</dt>
            <dd className="text-lg font-bold">
              <Link href="/debts">{m(today.receivables)}</Link>
            </dd>
          </div>
          <div className="py-3 pl-4">
            <dt className="text-sm text-[#cdd8ea]">Stock value, at cost</dt>
            <dd className="text-lg font-bold">
              <Link href="/inventory">{m(today.inventory_value)}</Link>
            </dd>
          </div>
        </dl>
      </section>
      <nav aria-label="Quick actions" className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
        <Quick href="/record/sale" icon={ShoppingBag}>
          Record sale
        </Quick>
        <Quick href="/record/expense" icon={Wallet}>
          Record expense
        </Quick>
        <Quick href="/customers/new" icon={UserPlus}>
          Add customer
        </Quick>
        <Quick href="/inventory/new" icon={Package}>
          Add product
        </Quick>
        <Quick href="/scan" icon={Camera}>
          Scan records
        </Quick>
        <Quick href="/quotations/new" icon={FileText}>
          Create quotation
        </Quick>
      </nav>
      {alerts.length > 0 && (
        <Section title="Needs your attention">
          <ul className="book">
            {alerts.map((a) => (
              <li key={a.id} className="border-line border-b last:border-0">
                <Link
                  href={a.href ?? "/alerts"}
                  className="hover:bg-navy-soft flex min-h-16 items-center gap-3 px-4 py-3"
                >
                  {a.severity === "info" ? (
                    <Info className="text-link size-5 shrink-0" aria-hidden />
                  ) : (
                    <AlertTriangle
                      className={`size-5 shrink-0 ${a.severity === "critical" ? "text-bad" : "text-warn"}`}
                      aria-hidden
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{a.title}</span>
                    <span className="text-muted block text-sm">{a.body}</span>
                  </span>
                  <ChevronRight className="text-muted size-5 shrink-0" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {empty ? (
        <Section title="Your records">
          <Empty
            title="Nothing recorded yet"
            action={
              <>
                <Button asChild>
                  <Link href="/record/sale">Record a sale</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/scan">Scan my notebook</Link>
                </Button>
              </>
            }
          >
            Record your first sale or expense and your figures will appear here.
          </Empty>
        </Section>
      ) : (
        <>
          <Section title="How business is going">
            <PeriodPicker value={p.key} from={p.from} to={p.to} today={c.today} />
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <Card>
                <h3 className="font-bold">Sales</h3>
                <p className="text-navy text-2xl font-extrabold">{m(now.revenue)}</p>
                <p className="text-muted mb-2 text-sm">
                  {cmp(now.revenue, before.revenue) ?? "Includes goods sold on credit"}
                </p>
                <TrendChart data={series} metric="sales" currency={cur} bucket={bucket} />
              </Card>
              <Card>
                <h3 className="font-bold">Expenses</h3>
                <p className="text-navy text-2xl font-extrabold">{m(now.operating_expenses)}</p>
                <p className="text-muted mb-2 text-sm">
                  {cmp(now.operating_expenses, before.operating_expenses) ?? "Running costs, not stock"}
                </p>
                <TrendChart data={series} metric="expenses" currency={cur} bucket={bucket} />
              </Card>
              <Card>
                <h3 className="font-bold">Estimated gross profit</h3>
                <p className="text-navy text-2xl font-extrabold">{m(now.gross_profit)}</p>
                <p className="text-muted mb-2 text-sm">
                  {now.profit_complete
                    ? "Sales minus what the goods cost you"
                    : `Leaves out ${m(now.uncosted_revenue)} of sales with no cost price`}
                </p>
                {now.revenue !== 0 && now.uncosted_revenue === now.revenue ? (
                  <p className="text-muted py-10 text-center">Add cost prices to your products to see profit.</p>
                ) : (
                  <TrendChart data={series} metric="gross_profit" currency={cur} bucket={bucket} />
                )}
              </Card>
              <Card>
                <h3 className="mb-3 font-bold">Where sales came from</h3>
                {products.length ? (
                  <>
                    <RankedBars
                      currency={cur}
                      rows={products
                        .filter((x) => x.revenue > 0)
                        .slice(0, 5)
                        .map((x) => ({ name: x.name, value: x.revenue }))}
                    />
                    {cats.length > 1 && (
                      <div className="border-line mt-5 border-t pt-2">
                        <h4 className="text-sm font-semibold">By category</h4>
                        <Figures currency={cur} rows={cats.slice(0, 4).map(([label, value]) => ({ label, value }))} />
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-muted py-10 text-center">No sales in this period.</p>
                )}
              </Card>
            </div>
            <Link
              href={`/reports?period=${p.key}&from=${p.from}&to=${p.to}`}
              className="text-link mt-3 inline-flex min-h-11 items-center gap-1 font-semibold"
            >
              Open the full report
              <ChevronRight className="size-4" aria-hidden />
            </Link>
          </Section>
          <Section
            title="Latest records"
            action={
              <Link href="/activity" className="text-link inline-flex min-h-11 items-center font-semibold">
                See all
              </Link>
            }
          >
            <TxnList rows={recent.rows} currency={cur} />
          </Section>
        </>
      )}
    </>
  );
}
