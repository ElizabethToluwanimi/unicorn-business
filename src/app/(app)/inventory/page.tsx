import type { Metadata } from "next";
import Link from "next/link";
import { ListRow, SearchBar } from "@/components/search-bar";
import { Badge, Card, Empty, Figures, PageHead, Pager } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { first, type Query } from "@/lib/data";
import { money, plural, qty } from "@/lib/format";
import { must, requireBusiness } from "@/lib/session";
import type { Product, Summary } from "@/lib/types";
export const metadata: Metadata = { title: "Inventory" };
const SIZE = 40;
export default async function Page({ searchParams }: { searchParams: Query }) {
  const c = await requireBusiness(),
    p = await searchParams,
    q = first(p.q)
      ?.slice(0, 60)
      .replace(/[,()"\\%_*]/g, " ")
      .trim(),
    f = first(p.filter) ?? "",
    page = Math.max(1, Number(first(p.page)) || 1),
    cur = c.business.currency;
  let x = c.db.from("product_list").select("*", { count: "exact" }).eq("business_id", c.business.id);
  x = f === "archived" ? x.not("archived_at", "is", null) : x.is("archived_at", null);
  if (q) x = x.or(`name.ilike.%${q}%,sku.ilike.%${q}%,category.ilike.%${q}%`);
  if (f === "low") x = x.eq("is_low", true);
  if (f === "services") x = x.eq("is_service", true);
  if (f === "nocost") x = x.is("avg_cost", null).eq("is_service", false);
  const [r, s] = await Promise.all([
    x
      .order("name")
      .order("id")
      .range((page - 1) * SIZE, page * SIZE - 1),
    c.db.rpc("report_summary", { b: c.business.id, f: c.today, t: c.today }),
  ]);
  const rows = must(r) as Product[],
    sum = must(s) as Summary,
    total = r.count ?? rows.length;
  return (
    <>
      <PageHead title="Inventory" sub={plural(total, "item")}>
        {c.canManage && (
          <Button asChild>
            <Link href="/inventory/new">Add product</Link>
          </Button>
        )}
        <Button asChild variant="outline">
          <Link href="/record/purchase">Buy stock</Link>
        </Button>
      </PageHead>
      <Card className="mb-5 max-w-md py-2">
        <Figures
          currency={cur}
          rows={[
            {
              label: "Stock value, at cost",
              value: sum.inventory_value,
              strong: true,
              note: sum.products_missing_cost
                ? `${plural(sum.products_missing_cost, "product has", "products have")} no cost price and ${sum.products_missing_cost === 1 ? "is" : "are"} not counted`
                : undefined,
            },
            { label: "Running low", value: String(sum.low_stock_count), tone: sum.low_stock_count ? "bad" : undefined },
          ]}
        />
      </Card>
      <SearchBar
        path="/inventory"
        q={first(p.q)}
        filter={f}
        placeholder="Product, code or category"
        filters={[
          ["", "All"],
          ["low", "Running low"],
          ["nocost", "No cost price"],
          ["services", "Services"],
          ["archived", "Archived"],
        ]}
      />
      {rows.length ? (
        <ul className="book">
          {rows.map((i) => (
            <ListRow
              key={i.id}
              href={`/inventory/${i.id}`}
              title={i.name}
              note={[
                i.category,
                i.selling_price !== null ? `Sells at ${money(i.selling_price, cur)}` : "No selling price",
              ]
                .filter(Boolean)
                .join(", ")}
              right={i.is_service ? "Service" : qty(i.stock_qty)}
              rightNote={i.is_service ? undefined : "in stock"}
              badge={
                i.is_low ? (
                  <Badge tone={i.stock_qty <= 0 ? "bad" : "warn"}>
                    {i.stock_qty < 0 ? "Below zero, count again" : i.stock_qty === 0 ? "Out of stock" : "Running low"}
                  </Badge>
                ) : undefined
              }
            />
          ))}
        </ul>
      ) : (
        <Empty
          title={q || f ? "Nothing matches" : "No products yet"}
          action={
            !q &&
            !f && (
              <>
                <Button asChild>
                  <Link href="/inventory/new">Add product</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/import">Import from Excel</Link>
                </Button>
              </>
            )
          }
        >
          {q || f
            ? "Try another word or filter."
            : "Add what you sell, with the cost price, so BizMind can track stock and work out profit."}
        </Empty>
      )}
      <Pager
        page={page}
        size={SIZE}
        total={total}
        href={(n) =>
          `/inventory?${new URLSearchParams({ ...(q ? { q } : {}), ...(f ? { filter: f } : {}), page: String(n) })}`
        }
      />
    </>
  );
}
