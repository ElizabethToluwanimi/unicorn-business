import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Card, Empty, Figures, PageHead, Section } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { TxnList } from "@/components/txn-list";
import { date, money, qty } from "@/lib/format";
import { must, requireBusiness } from "@/lib/session";
import type { Product, StockRow, TxnRow } from "@/lib/types";
export const metadata: Metadata = { title: "Product" };
const KIND: Record<string, string> = {
  opening: "Opening stock",
  purchase: "Bought",
  sale: "Sold",
  return: "Returned",
  adjustment: "Corrected",
  reversal: "Record voided",
};
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    c = await requireBusiness(),
    cur = c.business.currency;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const p = (await c.db.from("product_list").select("*").eq("business_id", c.business.id).eq("id", id).maybeSingle())
    .data as Product | null;
  if (!p) notFound();
  const [st, mv, tx] = await Promise.all([
    c.db.rpc("report_stock", { b: c.business.id, f: "2000-01-01", t: c.today }),
    c.db
      .from("inventory_movements")
      .select("id,kind,qty_delta,qty_after,reason,moved_on,transaction_id")
      .eq("product_id", id)
      .eq("business_id", c.business.id)
      .order("seq", { ascending: false })
      .limit(30),
    c.db.rpc("search_transactions", { b: c.business.id, q: { product_id: id }, lim: 10, off: 0 }),
  ]);
  const s = (must(st) as StockRow[]).find((x) => x.product_id === id),
    moves = must(mv) as {
      id: string;
      kind: string;
      qty_delta: number;
      qty_after: number;
      reason: string | null;
      moved_on: string;
      transaction_id: string | null;
    }[],
    rows = (must(tx) as { rows: TxnRow[] }).rows;
  return (
    <>
      <PageHead
        title={p.name}
        back={{ href: "/inventory", label: "Inventory" }}
        sub={
          <span className="flex flex-wrap items-center gap-2">
            {[p.category, p.sku].filter(Boolean).join(", ") || (p.is_service ? "Service" : "Product")}
            {p.is_low && <Badge tone="warn">Running low</Badge>}
            {p.archived_at && <Badge>Archived</Badge>}
          </span>
        }
      >
        <Button asChild size="sm">
          <Link href={`/record/sale?product=${id}`}>Record sale</Link>
        </Button>
        {!p.is_service && (
          <>
            <Button asChild size="sm" variant="outline">
              <Link href={`/record/purchase?product=${id}`}>Buy stock</Link>
            </Button>
            {c.canManage && (
              <Button asChild size="sm" variant="outline">
                <Link href={`/record/adjustment?product=${id}`}>Correct count</Link>
              </Button>
            )}
          </>
        )}
        {c.canManage && (
          <Button asChild size="sm" variant="outline">
            <Link href={`/inventory/${id}/edit`}>Edit</Link>
          </Button>
        )}
      </PageHead>
      <div className="grid items-start gap-5 sm:grid-cols-2">
        <Card>
          <h2 className="font-bold">Prices</h2>
          <Figures
            currency={cur}
            rows={[
              { label: "Selling price", value: p.selling_price },
              { label: "Latest cost price", value: p.cost_price },
              !p.is_service && {
                label: "Average cost",
                value: p.avg_cost,
                note: "Used to work out profit. It blends the cost of each batch you bought.",
              },
              p.selling_price !== null &&
                p.avg_cost !== null && {
                  label: "Profit on each",
                  value: p.selling_price - p.avg_cost,
                  strong: true,
                  tone: p.selling_price < p.avg_cost ? "bad" : "good",
                },
              !!p.supplier && { label: "Supplier", value: p.supplier },
              { label: "Added", value: date(p.created_at) },
            ]}
          />
          {p.description && (
            <p className="border-line text-muted border-t pt-3 text-sm whitespace-pre-wrap">{p.description}</p>
          )}
        </Card>
        {!p.is_service && (
          <Card>
            <h2 className="font-bold">Stock</h2>
            <Figures
              currency={cur}
              rows={[
                {
                  label: "In stock now",
                  value: qty(p.stock_qty),
                  strong: true,
                  tone: p.is_low ? "bad" : undefined,
                  note: p.low_stock_threshold ? `Warns you at ${qty(p.low_stock_threshold)}` : undefined,
                },
                { label: "Started with", value: qty(s?.opening) },
                { label: "Bought", value: qty(s?.purchased) },
                { label: "Sold", value: qty(s?.sold) },
                { label: "Returned", value: qty(s?.returned) },
                { label: "Corrected", value: qty(s?.adjusted) },
                { label: "Stock value, at cost", value: p.stock_value },
              ]}
            />
          </Card>
        )}
      </div>
      {!p.is_service && (
        <Section title="Stock movements">
          {moves.length ? (
            <ul className="book">
              {moves.map((m) => (
                <li
                  key={m.id}
                  className="border-line flex items-center justify-between gap-4 border-b px-4 py-3 last:border-0"
                >
                  <div>
                    <p className="font-semibold">
                      {m.transaction_id ? (
                        <Link className="text-link" href={`/activity/${m.transaction_id}`}>
                          {KIND[m.kind]}
                        </Link>
                      ) : (
                        KIND[m.kind]
                      )}
                    </p>
                    <p className="text-muted text-sm">
                      {date(m.moved_on)}
                      {m.reason && m.kind === "adjustment" ? `, ${m.reason}` : ""}
                    </p>
                  </div>
                  <p className="text-right">
                    <span className="font-bold">
                      {m.qty_delta > 0 ? "+" : "−"}
                      {qty(Math.abs(m.qty_delta))}
                    </span>
                    <span className="text-muted block text-sm">{qty(m.qty_after)} after</span>
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No stock movements yet" />
          )}
        </Section>
      )}
      <Section title="Latest records">
        {rows.length ? <TxnList rows={rows} currency={cur} /> : <Empty title={`No records for ${p.name} yet`} />}
      </Section>
      {p.selling_price !== null && p.avg_cost !== null && p.selling_price < p.avg_cost && (
        <p className="text-bad mt-4 text-sm">You sell this for less than the {money(p.avg_cost, cur)} it costs you.</p>
      )}
    </>
  );
}
