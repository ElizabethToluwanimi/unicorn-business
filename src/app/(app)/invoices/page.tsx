import type { Metadata } from "next";
import Link from "next/link";
import { ListRow, SearchBar } from "@/components/search-bar";
import { Empty, PageHead, Pager, StatusBadge } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { first, type Query } from "@/lib/data";
import { date, money, plural } from "@/lib/format";
import { must, requireBusiness } from "@/lib/session";
import type { Invoice } from "@/lib/types";
export const metadata: Metadata = { title: "Invoices" };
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
  let x = c.db.from("invoice_list").select("*", { count: "exact" }).eq("business_id", c.business.id);
  if (f) x = x.eq("payment_status", f);
  if (q) x = x.or(`customer_name.ilike.%${q}%,number.ilike.%${q}%`);
  const r = await x.order("created_at", { ascending: false }).range((page - 1) * SIZE, page * SIZE - 1),
    rows = must(r) as Invoice[],
    total = r.count ?? rows.length;
  return (
    <>
      <PageHead title="Invoices" sub={plural(total, "invoice")}>
        <Button asChild>
          <Link href="/invoices/new">Create invoice</Link>
        </Button>
      </PageHead>
      <SearchBar
        path="/invoices"
        q={first(p.q)}
        filter={f}
        placeholder="Customer or number"
        filters={[
          ["", "All"],
          ["draft", "Drafts"],
          ["unpaid", "Not paid"],
          ["partial", "Part paid"],
          ["overdue", "Overdue"],
          ["paid", "Paid"],
          ["void", "Void"],
        ]}
      />
      {rows.length ? (
        <ul className="book">
          {rows.map((d) => (
            <ListRow
              key={d.id}
              href={`/invoices/${d.id}`}
              title={d.customer_name}
              note={`${d.number}. Due ${date(d.due_date)}`}
              right={money(d.total, cur)}
              rightNote={d.status === "issued" && d.outstanding ? `${money(d.outstanding, cur)} left` : undefined}
              badge={<StatusBadge status={d.payment_status} />}
            />
          ))}
        </ul>
      ) : (
        <Empty
          title={q || f ? "Nothing matches" : "No invoices yet"}
          action={
            !q &&
            !f && (
              <Button asChild>
                <Link href="/invoices/new">Create invoice</Link>
              </Button>
            )
          }
        >
          {q || f
            ? "Try another word or filter."
            : "Bill a customer here, or open a sale you already recorded and create an invoice from it."}
        </Empty>
      )}
      <Pager
        page={page}
        size={SIZE}
        total={total}
        href={(n) =>
          `/invoices?${new URLSearchParams({ ...(q ? { q } : {}), ...(f ? { filter: f } : {}), page: String(n) })}`
        }
      />
    </>
  );
}
