import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageButton } from "@/components/message-box";
import { TxnList } from "@/components/txn-list";
import { Card, Empty, Figures, PageHead, Pager, Section } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { first, type Query } from "@/lib/data";
import { date, plural } from "@/lib/format";
import { reminder, whatsappNumber } from "@/lib/messages";
import { must, requireBusiness } from "@/lib/session";
import type { Customer, TxnRow } from "@/lib/types";
export const metadata: Metadata = { title: "Customer" };
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Query }) {
  const { id } = await params,
    page = Math.max(1, Number(first((await searchParams).page)) || 1),
    c = await requireBusiness();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const k = (
    await c.db.from("customer_balances").select("*").eq("business_id", c.business.id).eq("id", id).maybeSingle()
  ).data as Customer | null;
  if (!k) notFound();
  const h = must(
    await c.db.rpc("search_transactions", { b: c.business.id, q: { customer_id: id }, lim: 30, off: (page - 1) * 30 }),
  ) as { rows: TxnRow[]; total: number };
  return (
    <>
      <PageHead
        title={k.name}
        back={{ href: "/customers", label: "Customers" }}
        sub={[k.phone, k.email].filter(Boolean).join(", ") || "No contact details yet"}
      >
        {k.outstanding > 0 && (
          <>
            <Button asChild size="sm">
              <Link href={`/record/payment?customer=${id}&back=/customers/${id}`}>Record payment</Link>
            </Button>
            <MessageButton
              phone={whatsappNumber(k.phone, c.business.currency)}
              text={reminder({
                customer: k.name,
                business: c.business.name,
                outstanding: k.outstanding,
                currency: c.business.currency,
                due: k.next_due,
                overdue: k.overdue > 0,
              })}
            />
          </>
        )}
        <Button asChild size="sm" variant="outline">
          <Link href={`/record/sale?customer=${id}`}>Record sale</Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href={`/customers/${id}/edit`}>Edit</Link>
        </Button>
      </PageHead>
      <div className="grid items-start gap-5 lg:grid-cols-[20rem_1fr]">
        <Card>
          <Figures
            currency={c.business.currency}
            rows={[
              {
                label: "Owes you",
                value: k.outstanding,
                strong: true,
                tone: k.outstanding ? "bad" : undefined,
                note: k.overdue
                  ? "Some of this is overdue"
                  : k.next_due && k.outstanding
                    ? `Due ${date(k.next_due)}`
                    : undefined,
              },
              { label: "Total bought", value: k.total_purchases },
              { label: "Total paid", value: k.total_paid },
              { label: "Number of sales", value: String(k.sale_count) },
              { label: "First purchase", value: date(k.first_purchase) },
              { label: "Last purchase", value: date(k.last_purchase) },
            ]}
          />
          {k.address && (
            <p className="border-line border-t pt-3 text-sm">
              <span className="text-muted">Address: </span>
              {k.address}
            </p>
          )}
          {k.notes && (
            <p className="mt-2 text-sm whitespace-pre-wrap">
              <span className="text-muted">Notes: </span>
              {k.notes}
            </p>
          )}
        </Card>
        <Section
          title="History"
          className="mt-0"
          action={<span className="text-muted text-sm">{plural(h.total, "record")}</span>}
        >
          {h.rows.length ? (
            <TxnList rows={h.rows} currency={c.business.currency} />
          ) : (
            <Empty title="Nothing recorded with this customer yet" />
          )}
          <Pager page={page} size={30} total={h.total} href={(n) => `/customers/${id}?page=${n}`} />
        </Section>
      </div>
    </>
  );
}
