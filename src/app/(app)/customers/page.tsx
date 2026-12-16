import type { Metadata } from "next";
import Link from "next/link";
import { ListRow, SearchBar } from "@/components/search-bar";
import { Badge, Empty, PageHead, Pager } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { first, type Query } from "@/lib/data";
import { date, money, plural } from "@/lib/format";
import { addDays } from "@/lib/periods";
import { must, requireBusiness } from "@/lib/session";
import type { Customer } from "@/lib/types";
export const metadata: Metadata = { title: "Customers" };
const SIZE = 40;
export default async function Page({ searchParams }: { searchParams: Query }) {
  const c = await requireBusiness(),
    p = await searchParams,
    q = first(p.q)?.slice(0, 60),
    f = first(p.filter) ?? "",
    page = Math.max(1, Number(first(p.page)) || 1);
  let x = c.db.from("customer_balances").select("*", { count: "exact" }).eq("business_id", c.business.id);
  x = f === "archived" ? x.not("archived_at", "is", null) : x.is("archived_at", null);
  if (q) x = x.ilike(/^[+\d\s-]+$/.test(q) ? "phone" : "name", `%${q.replace(/[%_\\]/g, "\\$&")}%`);
  if (f === "owing") x = x.gt("outstanding", 0);
  if (f === "quiet") x = x.lt("last_purchase", addDays(c.today, -60));
  const r = await x
    .order(f === "owing" ? "outstanding" : f === "quiet" ? "last_purchase" : "name", { ascending: f !== "owing" })
    .order("id")
    .range((page - 1) * SIZE, page * SIZE - 1);
  const rows = must(r) as Customer[],
    cur = c.business.currency,
    total = r.count ?? rows.length;
  return (
    <>
      <PageHead title="Customers" sub={plural(total, "customer")}>
        <Button asChild>
          <Link href="/customers/new">Add customer</Link>
        </Button>
      </PageHead>
      <SearchBar
        path="/customers"
        q={q}
        filter={f}
        placeholder="Name or phone number"
        filters={[
          ["", "All"],
          ["owing", "Owing you"],
          ["quiet", "Not bought in 60 days"],
          ["archived", "Archived"],
        ]}
      />
      {rows.length ? (
        <ul className="book">
          {rows.map((k) => (
            <ListRow
              key={k.id}
              href={`/customers/${k.id}`}
              title={k.name}
              note={k.last_purchase ? `Last bought ${date(k.last_purchase)}` : (k.phone ?? "No purchases yet")}
              right={k.outstanding ? money(k.outstanding, cur) : undefined}
              rightNote="owes you"
              badge={k.overdue ? <Badge tone="bad">{money(k.overdue, cur)} overdue</Badge> : undefined}
            />
          ))}
        </ul>
      ) : (
        <Empty
          title={q || f ? "No customers match" : "No customers yet"}
          action={
            !q &&
            !f && (
              <Button asChild>
                <Link href="/customers/new">Add customer</Link>
              </Button>
            )
          }
        >
          {q || f
            ? "Try another name or filter."
            : "Customers are also added for you when you record a sale with their name."}
        </Empty>
      )}
      <Pager
        page={page}
        size={SIZE}
        total={total}
        href={(n) =>
          `/customers?${new URLSearchParams({ ...(q ? { q } : {}), ...(f ? { filter: f } : {}), page: String(n) })}`
        }
      />
    </>
  );
}
