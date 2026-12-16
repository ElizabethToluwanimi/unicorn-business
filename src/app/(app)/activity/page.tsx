import type { Metadata } from "next";
import Link from "next/link";
import { Search, SlidersHorizontal } from "lucide-react";
import { TxnList } from "@/components/txn-list";
import { Empty, PageHead, Pager } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { first, pickLists, type Query } from "@/lib/data";
import { parseAmount, plural, TXN_LABEL } from "@/lib/format";
import { must, requireBusiness } from "@/lib/session";
import type { TxnRow } from "@/lib/types";
export const metadata: Metadata = { title: "Activity" };
const KEYS = ["q", "type", "payment", "customer_id", "product_id", "from", "to", "min", "max"] as const;
const SIZE = 30;
export default async function Page({ searchParams }: { searchParams: Query }) {
  const c = await requireBusiness(),
    raw = await searchParams,
    page = Math.max(1, Number(first(raw.page)) || 1);
  const f = Object.fromEntries(KEYS.map((k) => [k, first(raw[k])]).filter(([, v]) => v)) as Record<string, string>;
  const l = await pickLists(c);
  const { rows, total } = must(
    await c.db.rpc("search_transactions", {
      b: c.business.id,
      q: {
        ...f,
        min: f.min ? String(parseAmount(f.min) ?? "") : "",
        max: f.max ? String(parseAmount(f.max) ?? "") : "",
      },
      lim: SIZE,
      off: (page - 1) * SIZE,
    }),
  ) as { rows: TxnRow[]; total: number };
  const on = Object.keys(f).filter((k) => k !== "q").length;
  const href = (n: number) => `/activity?${new URLSearchParams({ ...f, page: String(n) })}`;
  const lab = "text-sm font-semibold";
  return (
    <>
      <PageHead title="Activity" sub={plural(total, "record")}>
        <Button asChild className="max-lg:hidden">
          <Link href="/record">Record activity</Link>
        </Button>
      </PageHead>
      <form className="mb-5 space-y-3" role="search">
        <div className="flex gap-2">
          <label className="relative flex-1">
            <span className="sr-only">Search records</span>
            <Search className="text-muted pointer-events-none absolute top-3.5 left-3 size-5" aria-hidden />
            <input
              className="control pl-10"
              type="search"
              name="q"
              defaultValue={f.q}
              placeholder="Name, item or TX number"
            />
          </label>
          <Button type="submit" variant="outline">
            Search
          </Button>
        </div>
        <details open={on > 0} className="border-line rounded-lg border bg-white">
          <summary className="text-navy flex min-h-11 cursor-pointer items-center gap-2 px-3.5 text-sm font-semibold">
            <SlidersHorizontal className="size-4" aria-hidden />
            Filters{on > 0 && `, ${on} on`}
          </summary>
          <div className="border-line grid gap-3 border-t p-3.5 sm:grid-cols-3">
            <label className={lab}>
              Type
              <select name="type" className="control mt-1" defaultValue={f.type ?? ""}>
                <option value="">All types</option>
                <option value="all_sales">All sales</option>
                {Object.entries(TXN_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className={lab}>
              Payment
              <select name="payment" className="control mt-1" defaultValue={f.payment ?? ""}>
                <option value="">Any</option>
                <option value="paid">Paid</option>
                <option value="partial">Part paid</option>
                <option value="unpaid">Not paid</option>
                <option value="overdue">Overdue</option>
              </select>
            </label>
            <label className={lab}>
              Customer
              <select name="customer_id" className="control mt-1" defaultValue={f.customer_id ?? ""}>
                <option value="">Any</option>
                {l.customers.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={lab}>
              Product
              <select name="product_id" className="control mt-1" defaultValue={f.product_id ?? ""}>
                <option value="">Any</option>
                {l.products.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={lab}>
              From
              <input type="date" name="from" className="control mt-1" defaultValue={f.from} max={c.today} />
            </label>
            <label className={lab}>
              To
              <input type="date" name="to" className="control mt-1" defaultValue={f.to} max={c.today} />
            </label>
            <label className={lab}>
              Lowest amount
              <input name="min" className="control mt-1" defaultValue={f.min} placeholder="For example: 5k" />
            </label>
            <label className={lab}>
              Highest amount
              <input name="max" className="control mt-1" defaultValue={f.max} />
            </label>
            <div className="flex items-end gap-2">
              <Button type="submit" className="flex-1">
                Show
              </Button>
              <Button asChild variant="outline">
                <Link href="/activity">Clear</Link>
              </Button>
            </div>
          </div>
        </details>
      </form>
      {rows.length ? (
        <TxnList rows={rows} currency={c.business.currency} />
      ) : on || f.q ? (
        <Empty
          title="No records match"
          action={
            <Button asChild variant="outline">
              <Link href="/activity">Clear search and filters</Link>
            </Button>
          }
        />
      ) : (
        <Empty
          title="Nothing recorded yet"
          action={
            <Button asChild>
              <Link href="/record">Record activity</Link>
            </Button>
          }
        >
          Everything you record shows here, newest first.
        </Empty>
      )}
      <Pager page={page} size={SIZE} total={total} href={href} />
    </>
  );
}
