import type { Metadata } from "next";
import Link from "next/link";
import { MessageButton } from "@/components/message-box";
import { WriteOff } from "@/components/write-off";
import { SearchBar } from "@/components/search-bar";
import { Card, Empty, Figures, PageHead, StatusBadge } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { all, first, type Query } from "@/lib/data";
import { date, money, plural } from "@/lib/format";
import { reminder, whatsappNumber } from "@/lib/messages";
import { requireBusiness } from "@/lib/session";
import type { Debt } from "@/lib/types";
export const metadata: Metadata = { title: "Who owes you" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const c = await requireBusiness(),
    p = await searchParams,
    f = first(p.status) ?? "",
    q = first(p.q)?.toLowerCase(),
    m = (v: number) => money(v, c.business.currency);
  const every = await all<Debt>((a, z) =>
    c.db
      .from("debts")
      .select("*")
      .eq("business_id", c.business.id)
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("sale_date")
      .order("id")
      .range(a, z),
  );
  const open = every.filter((d) => d.outstanding > 0),
    rows = (f ? every.filter((d) => d.status === f) : open)
      .filter((d) => !q || d.customer_name.toLowerCase().includes(q))
      .slice(0, 200);
  const sum = (x: Debt[]) => x.reduce((a, d) => a + d.outstanding, 0),
    late = open.filter((d) => d.status === "overdue");
  return (
    <>
      <PageHead
        title="Who owes you"
        sub={`${plural(new Set(open.map((d) => d.customer_id)).size, "customer")} with a balance`}
      >
        <Button asChild size="sm">
          <Link href="/record/payment">Record payment</Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href="/record/debt">Add an old debt</Link>
        </Button>
      </PageHead>
      <Card className="mb-5 max-w-md py-2">
        <Figures
          currency={c.business.currency}
          rows={[
            { label: "Total owed to you", value: sum(open), strong: true },
            { label: "Overdue", value: sum(late), tone: late.length ? "bad" : undefined },
          ]}
        />
      </Card>
      <SearchBar
        path="/debts"
        name="status"
        filter={f}
        q={first(p.q)}
        placeholder="Customer name"
        filters={[
          ["", "All unpaid"],
          ["overdue", "Overdue"],
          ["partial", "Part paid"],
          ["due", "Due"],
          ["paid", "Paid"],
        ]}
      />
      {rows.length ? (
        <ul className="space-y-3">
          {rows.map((d) => (
            <li key={d.id}>
              <Card>
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <Link href={`/customers/${d.customer_id}`} className="text-link text-lg font-bold">
                      {d.customer_name}
                    </Link>
                    <p className="text-muted text-sm">
                      <Link href={`/activity/${d.transaction_id}`} className="underline">
                        {d.description}
                      </Link>
                      , {date(d.sale_date)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xl font-extrabold">{m(d.outstanding)}</p>
                    <StatusBadge status={d.status} />
                  </div>
                </div>
                <p className="text-muted mt-2 text-sm">
                  {m(d.amount_paid)} paid of {m(d.total - d.credited)}.{" "}
                  {d.outstanding > 0
                    ? d.due_date
                      ? d.days_overdue
                        ? `Due ${date(d.due_date)}, ${plural(d.days_overdue, "day")} ago.`
                        : `Due ${date(d.due_date)}.`
                      : "No due date set."
                    : "Settled."}
                </p>
                {d.outstanding > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button asChild size="sm">
                      <Link href={`/record/payment?sale=${d.transaction_id}&back=/debts`}>Record payment</Link>
                    </Button>
                    <MessageButton
                      phone={whatsappNumber(d.customer_phone, c.business.currency)}
                      text={reminder({
                        customer: d.customer_name,
                        business: c.business.name,
                        outstanding: d.outstanding,
                        currency: c.business.currency,
                        due: d.due_date,
                        overdue: d.status === "overdue",
                        what: d.is_opening ? null : d.description,
                      })}
                    />
                    {c.canManage && <WriteOff saleId={d.id} name={d.customer_name} amount={m(d.outstanding)} />}
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <Empty
          title={f || q ? "Nothing matches" : "Nobody owes you money"}
          action={
            !f &&
            !q && (
              <Button asChild variant="outline">
                <Link href="/record/sale?credit=1">Record a credit sale</Link>
              </Button>
            )
          }
        >
          {f || q ? "Try another filter." : "When a customer takes goods and pays later, the balance shows here."}
        </Empty>
      )}
    </>
  );
}
