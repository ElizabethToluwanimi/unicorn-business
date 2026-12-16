import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { IssueButton, ShareDoc, VoidInvoice } from "@/components/docs/doc-actions";
import { DocView } from "@/components/docs/doc-view";
import { Card, Notice, PageHead, Section, StatusBadge } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { date, money } from "@/lib/format";
import { must, requireBusiness } from "@/lib/session";
import type { DocItem, Invoice } from "@/lib/types";
export const metadata: Metadata = { title: "Invoice" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    c = await requireBusiness(),
    m = (v: number) => money(v, c.business.currency);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = (await c.db.from("invoice_list").select("*").eq("id", id).eq("business_id", c.business.id).maybeSingle())
    .data as Invoice | null;
  if (!d) notFound();
  const items = must(await c.db.from("invoice_items").select("*").eq("invoice_id", id).order("position")) as DocItem[],
    pays = d.sale_id
      ? (must(
          await c.db
            .from("payments")
            .select("id,amount,direction,method,paid_on,transaction_id")
            .eq("sale_id", d.sale_id)
            .eq("business_id", c.business.id)
            .eq("voided", false)
            .order("paid_on"),
        ) as {
          id: string;
          amount: number;
          direction: string;
          method: string;
          paid_on: string;
          transaction_id: string;
        }[])
      : [];
  return (
    <>
      <PageHead
        title={d.number}
        back={{ href: "/invoices", label: "Invoices" }}
        sub={
          <span className="flex items-center gap-2">
            {d.customer_name}
            <StatusBadge status={d.payment_status} />
          </span>
        }
      >
        {d.status === "draft" && (
          <>
            <IssueButton id={id} total={d.total} currency={c.business.currency} />
            <Button asChild size="sm" variant="outline">
              <Link href={`/invoices/${id}/edit`}>Edit</Link>
            </Button>
          </>
        )}
        {d.status === "issued" && d.outstanding > 0 && (
          <Button asChild size="sm">
            <Link href={`/record/payment?sale=${d.transaction_id}&back=/invoices/${id}`}>Record payment</Link>
          </Button>
        )}
        <ShareDoc
          kind="invoice"
          id={id}
          number={d.number}
          message={`Hello ${d.customer_name.split(" ")[0]}, here is your invoice ${d.number} for ${m(d.total)}${d.status === "issued" && d.outstanding < d.total ? `, with ${m(d.outstanding)} left to pay` : ""}, due ${date(d.due_date)}. ${c.business.name}`}
        />
        {d.status !== "void" && c.canManage && (
          <VoidInvoice id={id} number={d.number} createdSale={d.created_sale} issued={d.status === "issued"} />
        )}
      </PageHead>
      {d.status === "draft" && (
        <Notice className="mb-4">
          This is a draft. No sale has been recorded yet. Issue it when the customer confirms the order.
        </Notice>
      )}
      {d.status === "void" && <Notice className="mb-4">This invoice is void.</Notice>}
      <DocView kind="invoice" doc={d} items={items} business={c.business} />
      {d.status === "issued" && (
        <Section
          title="Payment history"
          action={
            d.transaction_id && (
              <Link
                className="text-link inline-flex min-h-11 items-center font-semibold"
                href={`/activity/${d.transaction_id}`}
              >
                Open the sale
              </Link>
            )
          }
        >
          {pays.length ? (
            <ul className="book">
              {pays.map((p) => (
                <li key={p.id} className="border-line flex justify-between gap-4 border-b px-4 py-3 last:border-0">
                  <Link href={`/activity/${p.transaction_id}`} className="text-link">
                    {date(p.paid_on)}, {p.method}
                    {p.direction === "out" && " (refund)"}
                  </Link>
                  <span className="font-bold">
                    {p.direction === "out" ? "−" : ""}
                    {m(p.amount)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Card className="text-muted">No payments yet.</Card>
          )}
        </Section>
      )}
    </>
  );
}
