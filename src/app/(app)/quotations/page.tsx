import type { Metadata } from "next";
import Link from "next/link";
import { ListRow, SearchBar } from "@/components/search-bar";
import { Empty, PageHead, Pager, StatusBadge } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { first, type Query } from "@/lib/data";
import { date, money, plural } from "@/lib/format";
import { must, requireBusiness } from "@/lib/session";
import type { Quotation } from "@/lib/types";
export const metadata: Metadata = { title: "Quotations" };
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
  let x = c.db.from("quotations").select("*", { count: "exact" }).eq("business_id", c.business.id);
  if (f) x = x.eq("status", f);
  if (q) x = x.or(`customer_name.ilike.%${q}%,number.ilike.%${q}%`);
  const r = await x.order("created_at", { ascending: false }).range((page - 1) * SIZE, page * SIZE - 1),
    rows = must(r) as Quotation[],
    total = r.count ?? rows.length;
  return (
    <>
      <PageHead title="Quotations" sub={plural(total, "quotation")}>
        <Button asChild>
          <Link href="/quotations/new">Create quotation</Link>
        </Button>
      </PageHead>
      <SearchBar
        path="/quotations"
        q={first(p.q)}
        filter={f}
        placeholder="Customer or number"
        filters={[
          ["", "All"],
          ["draft", "Drafts"],
          ["sent", "Sent"],
          ["accepted", "Accepted"],
          ["converted", "Invoiced"],
          ["rejected", "Rejected"],
          ["expired", "Expired"],
        ]}
      />
      {rows.length ? (
        <ul className="book">
          {rows.map((d) => (
            <ListRow
              key={d.id}
              href={`/quotations/${d.id}`}
              title={d.customer_name}
              note={`${d.number}. Valid until ${date(d.expiry_date)}`}
              right={money(d.total, cur)}
              rightNote={undefined}
              badge={<StatusBadge status={d.status} />}
            />
          ))}
        </ul>
      ) : (
        <Empty
          title={q || f ? "Nothing matches" : "No quotations yet"}
          action={
            !q &&
            !f && (
              <Button asChild>
                <Link href="/quotations/new">Create quotation</Link>
              </Button>
            )
          }
        >
          {q || f
            ? "Try another word or filter."
            : "Create a price quote, share it as a PDF, and turn it into an invoice when the customer accepts."}
        </Empty>
      )}
      <Pager
        page={page}
        size={SIZE}
        total={total}
        href={(n) =>
          `/quotations?${new URLSearchParams({ ...(q ? { q } : {}), ...(f ? { filter: f } : {}), page: String(n) })}`
        }
      />
    </>
  );
}
