import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EditDetails, InvoiceButton, VoidButton } from "@/components/txn-actions";
import { Card, Figures, Notice, PageHead, Section, StatusBadge } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { date, money, qty, TXN_LABEL } from "@/lib/format";
import { must, requireBusiness } from "@/lib/session";
export const metadata: Metadata = { title: "Record" };
const SOURCE: Record<string, string> = {
  scan: "Scanned",
  note: "Quick note",
  import: "Imported from a spreadsheet",
  invoice: "Created by an invoice",
};
const CORRECT: Record<string, string> = {
  sale: "sale",
  credit_sale: "sale",
  expense: "expense",
  customer_payment: "payment",
  stock_purchase: "purchase",
  supplier_payment: "supplier-payment",
  other_income: "income",
  opening_balance: "debt",
};
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    c = await requireBusiness();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const t = must(await c.db.rpc("get_transaction", { b: c.business.id, txn: id }));
  if (!t?.id) notFound();
  const m = (v: number) => money(v, c.business.currency),
    s = t.sale,
    live = t.status === "posted",
    saleLike = ["sale", "credit_sale"].includes(t.type),
    left = s?.outstanding ?? t.purchase?.outstanding ?? 0;
  const status = !live
    ? "voided"
    : s
      ? s.outstanding === 0
        ? "paid"
        : s.due_date && s.due_date < c.today
          ? "overdue"
          : s.amount_paid > 0
            ? "partial"
            : "due"
      : null;
  const mayReturn =
    saleLike && live && t.items.some((i: { quantity: number; returned_qty: number }) => i.quantity > i.returned_qty);
  const payments = t.payments.filter((p: { voided: boolean }) => !p.voided || !live);
  return (
    <>
      <PageHead
        title={
          t.type === "sale" || t.type === "credit_sale"
            ? `Sale ${t.customer ? `to ${t.customer}` : ""}`
            : t.description || TXN_LABEL[t.type]
        }
        back={{ href: "/activity", label: "Activity" }}
        sub={
          <span className="flex flex-wrap items-center gap-2">
            {t.txn_no}, {date(t.txn_date)}
            <StatusBadge status={status} />
          </span>
        }
      >
        {live && (
          <>
            {s && left > 0 && (
              <Button asChild size="sm">
                <Link href={`/record/payment?sale=${t.id}`}>Record payment</Link>
              </Button>
            )}
            {saleLike &&
              (t.invoice ? (
                <Button asChild size="sm" variant="outline">
                  <Link href={`/invoices/${t.invoice.id}`}>Open {t.invoice.number}</Link>
                </Button>
              ) : (
                <InvoiceButton saleId={s.id}>Create invoice</InvoiceButton>
              ))}
            {mayReturn && (
              <Button asChild size="sm" variant="outline">
                <Link href={`/record/refund?sale=${t.id}`}>Refund</Link>
              </Button>
            )}
            {c.canManage && (
              <>
                {CORRECT[t.type] && !t.invoice && (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/record/${CORRECT[t.type]}?correct=${t.id}`}>Correct</Link>
                  </Button>
                )}
                <VoidButton id={t.id} label={t.txn_no} />
              </>
            )}
          </>
        )}
      </PageHead>
      {!live && (
        <Notice className="mb-5">
          Voided on {date(t.voided_at)}. Reason: {t.void_reason}.
          {t.corrected_by && (
            <>
              {" "}
              Replaced by{" "}
              <Link className="text-link font-semibold" href={`/activity/${t.corrected_by.id}`}>
                {t.corrected_by.txn_no}
              </Link>
              .
            </>
          )}
        </Notice>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-5">
          {t.items.length > 0 && (
            <Card>
              <h2 className="mb-1 font-bold">{t.purchase ? "Bought" : "Sold"}</h2>
              <ul>
                {t.items.map(
                  (i: {
                    id: string;
                    product_id: string | null;
                    description: string;
                    quantity: number;
                    unit_price?: number;
                    unit_cost?: number | null;
                    line_total: number;
                    returned_qty?: number;
                  }) => (
                    <li key={i.id} className="border-line flex justify-between gap-4 border-b py-3 last:border-0">
                      <div>
                        {i.product_id ? (
                          <Link href={`/inventory/${i.product_id}`} className="text-link font-semibold">
                            {i.description}
                          </Link>
                        ) : (
                          <span className="font-semibold">{i.description}</span>
                        )}
                        <p className="text-muted text-sm">
                          {qty(i.quantity)} × {m((t.purchase ? i.unit_cost : i.unit_price) ?? 0)}
                          {!!i.returned_qty && `, ${qty(i.returned_qty)} returned`}
                        </p>
                      </div>
                      <span className="font-semibold">{m(i.line_total)}</span>
                    </li>
                  ),
                )}
              </ul>
            </Card>
          )}
          <Card>
            <h2 className="mb-1 font-bold">Details</h2>
            <Figures
              currency={c.business.currency}
              rows={[
                { label: "Type", value: TXN_LABEL[t.type] },
                t.customer && { label: "Customer", value: t.customer },
                t.supplier && { label: "Supplier", value: t.supplier },
                t.expense && { label: "Category", value: t.expense.category },
                s?.due_date && { label: "Due", value: date(s.due_date) },
                SOURCE[t.source] && { label: "How it was added", value: SOURCE[t.source] },
                t.corrects && { label: "Corrects", value: t.corrects.txn_no },
              ]}
            />
            {t.notes && <p className="border-line mt-3 border-t pt-3 whitespace-pre-wrap">{t.notes}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {t.document && (
                <Button asChild size="sm" variant="outline">
                  <Link href={`/scan/${t.document}`}>See the original</Link>
                </Button>
              )}
              {t.expense?.receipt_document_id && (
                <Button asChild size="sm" variant="outline">
                  <a href={`/api/files/${t.expense.receipt_document_id}`} target="_blank" rel="noreferrer">
                    Open receipt
                  </a>
                </Button>
              )}
              {t.customer_id && (
                <Button asChild size="sm" variant="outline">
                  <Link href={`/customers/${t.customer_id}`}>Open customer</Link>
                </Button>
              )}
              {live && c.canManage && (
                <EditDetails
                  id={t.id}
                  notes={t.notes ?? ""}
                  due={s?.due_date ?? ""}
                  hasDue={!!s && left > 0}
                  saleDate={t.txn_date}
                />
              )}
            </div>
          </Card>
        </div>
        <div className="space-y-5">
          <Card>
            {s ? (
              <Figures
                currency={c.business.currency}
                rows={[
                  { label: "Subtotal", value: s.subtotal },
                  s.discount > 0 && { label: "Discount", value: -s.discount },
                  s.charges > 0 && { label: "Charges", value: s.charges },
                  s.tax > 0 && { label: "Tax", value: s.tax },
                  { label: "Total", value: s.total, strong: true },
                  { label: "Paid", value: s.amount_paid },
                  s.credited > 0 && { label: "Refunded or written off", value: -s.credited },
                  {
                    label: "Still owed",
                    value: s.outstanding,
                    strong: true,
                    tone: s.outstanding > 0 && live ? "bad" : undefined,
                  },
                ]}
              />
            ) : t.purchase ? (
              <Figures
                currency={c.business.currency}
                rows={[
                  { label: "Total", value: t.purchase.total, strong: true },
                  { label: "Paid", value: t.purchase.amount_paid },
                  { label: "You still owe", value: t.purchase.outstanding, strong: true },
                ]}
              />
            ) : (
              <Figures
                currency={c.business.currency}
                rows={[
                  { label: t.type === "stock_adjustment" ? "Value at cost" : "Amount", value: t.amount, strong: true },
                  t.refund?.credited > 0 && { label: "Taken off the debt", value: t.refund.credited },
                  t.refund?.cash_returned > 0 && { label: "Money returned", value: t.refund.cash_returned },
                ]}
              />
            )}
          </Card>
          {payments.length > 0 && (
            <Card>
              <h2 className="mb-1 font-bold">Money</h2>
              <ul>
                {payments.map(
                  (p: {
                    id: string;
                    amount: number;
                    direction: string;
                    method: string;
                    paid_on: string;
                    transaction_id: string;
                    txn_no: string;
                    voided: boolean;
                  }) => (
                    <li key={p.id} className="border-line flex justify-between gap-3 border-b py-2.5 last:border-0">
                      <span className="text-sm">
                        {date(p.paid_on)}, {p.method}
                        {p.transaction_id !== t.id && (
                          <Link href={`/activity/${p.transaction_id}`} className="text-link block">
                            {p.txn_no}
                          </Link>
                        )}
                      </span>
                      <span
                        className={`font-semibold ${p.voided ? "text-muted line-through" : p.direction === "in" ? "text-good" : ""}`}
                      >
                        {p.direction === "out" ? "−" : ""}
                        {m(p.amount)}
                      </span>
                    </li>
                  ),
                )}
              </ul>
            </Card>
          )}
          {t.movements.length > 0 && (
            <Card>
              <h2 className="mb-1 font-bold">Stock changes</h2>
              <ul className="text-sm">
                {t.movements.map(
                  (x: { product: string; product_id: string; qty: number; after: number; kind: string }, i: number) => (
                    <li key={i} className="border-line flex justify-between gap-3 border-b py-2.5 last:border-0">
                      <span>{x.product}</span>
                      <span className="font-semibold">
                        {x.qty > 0 ? "+" : "−"}
                        {qty(Math.abs(x.qty))}
                        <span className="text-muted font-normal">, {qty(x.after)} after</span>
                      </span>
                    </li>
                  ),
                )}
              </ul>
            </Card>
          )}
        </div>
      </div>
      <Section title="History">
        <ul className="book">
          {t.audit.map((a: { action: string; reason: string | null; at: string }, i: number) => (
            <li
              key={i}
              className="border-line flex flex-wrap justify-between gap-2 border-b px-4 py-3 text-sm last:border-0"
            >
              <span>
                <strong>{{ create: "Recorded", void: "Voided", update: "Edited" }[a.action] ?? a.action}</strong>
                {a.reason && `: ${a.reason}`}
              </span>
              <span className="text-muted">
                {new Date(a.at).toLocaleString("en-GB", {
                  timeZone: c.business.timezone,
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
