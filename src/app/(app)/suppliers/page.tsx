import type { Metadata } from "next";
import Link from "next/link";
import { ListRow, SearchBar } from "@/components/search-bar";
import { Empty, PageHead } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { first, type Query } from "@/lib/data";
import { date, money, plural } from "@/lib/format";
import { must, requireBusiness } from "@/lib/session";
import type { Supplier } from "@/lib/types";
export const metadata: Metadata = { title: "Suppliers" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const c = await requireBusiness(),
    p = await searchParams,
    q = first(p.q)?.slice(0, 60),
    f = first(p.filter) ?? "";
  let x = c.db.from("supplier_balances").select("*").eq("business_id", c.business.id);
  x = f === "archived" ? x.not("archived_at", "is", null) : x.is("archived_at", null);
  if (q) x = x.ilike("name", `%${q.replace(/[%_\\]/g, "\\$&")}%`);
  if (f === "owed") x = x.gt("outstanding", 0);
  const rows = must(await x.order("name").limit(500)) as Supplier[];
  return (
    <>
      <PageHead title="Suppliers" sub={plural(rows.length, "supplier")}>
        <Button asChild>
          <Link href="/suppliers/new">Add supplier</Link>
        </Button>
      </PageHead>
      <SearchBar
        path="/suppliers"
        q={q}
        filter={f}
        placeholder="Supplier name"
        filters={[
          ["", "All"],
          ["owed", "You owe"],
          ["archived", "Archived"],
        ]}
      />
      {rows.length ? (
        <ul className="book">
          {rows.map((s) => (
            <ListRow
              key={s.id}
              href={`/suppliers/${s.id}`}
              title={s.name}
              note={
                s.last_purchase
                  ? `Last bought from ${date(s.last_purchase)}`
                  : (s.products_supplied ?? "No purchases yet")
              }
              right={s.outstanding ? money(s.outstanding, c.business.currency) : undefined}
              rightNote="you owe"
            />
          ))}
        </ul>
      ) : (
        <Empty title={q || f ? "No suppliers match" : "No suppliers yet"}>
          {q || f
            ? "Try another name or filter."
            : "Suppliers are also added for you when you record a stock purchase with their name."}
        </Empty>
      )}
    </>
  );
}
