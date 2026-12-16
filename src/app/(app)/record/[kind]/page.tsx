import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdjustForm, MoneyForm, RefundForm, type MoneyStart } from "@/components/record/money-form";
import { SaleForm, type SaleStart } from "@/components/record/sale-form";
import { Empty, Notice, PageHead } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { first, pickLists, type Query } from "@/lib/data";
import { must, requireBusiness } from "@/lib/session";
import { money } from "@/lib/format";
import { isDate } from "@/lib/periods";
const TITLE: Record<string, string> = {
  sale: "Record a sale",
  expense: "Record an expense",
  payment: "Record a customer payment",
  purchase: "Record a stock purchase",
  debt: "Record an old debt",
  income: "Record other income",
  adjustment: "Correct a stock count",
  "supplier-payment": "Record a supplier payment",
  refund: "Refund a sale",
};
export async function generateMetadata({ params }: { params: Promise<{ kind: string }> }): Promise<Metadata> {
  return { title: TITLE[(await params).kind] };
}
const UUID = /^[0-9a-f-]{36}$/i;
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ kind: string }>;
  searchParams: Query;
}) {
  const { kind } = await params,
    q = await searchParams;
  if (!TITLE[kind]) notFound();
  const c = await requireBusiness(),
    l = await pickLists(c),
    common = { today: c.today, currency: c.business.currency };
  const fixId = first(q.correct);
  const fix =
    fixId && UUID.test(fixId) ? must(await c.db.rpc("get_transaction", { b: c.business.id, txn: fixId })) : null;
  if (fixId && (!fix || fix.status !== "posted")) notFound();
  const back = fix ? { href: `/activity/${fix.id}`, label: fix.txn_no } : { href: "/record", label: "Record activity" };
  const pay = fix?.payments?.find((p: { transaction_id: string }) => p.transaction_id === fix.id);
  const head = (
    <>
      <PageHead title={fix ? `Correct ${fix.txn_no}` : TITLE[kind]} back={back} />
      {fix && (
        <Notice className="mb-5">
          The original record is kept and marked as voided. This corrected one takes its place in your totals.
        </Notice>
      )}
    </>
  );
  if (fix && !c.canManage)
    return (
      <>
        {head}
        <Empty title="Only the owner or a manager can correct records" />
      </>
    );
  const asked = first(q.customer) ?? first(q.supplier),
    person =
      (kind === "supplier-payment" || kind === "purchase" ? l.suppliers : l.customers).find((p) => p.id === asked) ??
      null;
  if (kind === "sale" || kind === "purchase") {
    const src = fix?.sale ?? fix?.purchase;
    const prod = l.products.find((p) => p.id === first(q.product));
    const start: SaleStart | undefined = fix
      ? {
          date: fix.txn_date,
          due_date: fix.sale?.due_date ?? null,
          customer:
            fix.customer_id || fix.supplier_id
              ? { id: fix.customer_id ?? fix.supplier_id, name: fix.customer ?? fix.supplier }
              : null,
          items: fix.items.map(
            (i: {
              product_id: string | null;
              description: string;
              quantity: number;
              unit_price?: number;
              unit_cost?: number;
            }) => ({
              product_id: i.product_id,
              description: i.description,
              quantity: i.quantity,
              price: (kind === "sale" ? i.unit_price : i.unit_cost) ?? 0,
            }),
          ),
          discount: fix.sale?.discount ?? 0,
          charges: fix.sale?.charges ?? 0,
          amount_paid: src?.amount_paid ?? 0,
          method: pay?.method ?? "Cash",
          notes: fix.notes ?? "",
          corrects_id: fix.id,
        }
      : undefined;
    const seeded =
      !fix && (person || prod)
        ? {
            date: c.today,
            due_date: null,
            customer: person,
            items: prod
              ? [
                  {
                    product_id: prod.id,
                    description: prod.name,
                    quantity: 1,
                    price: (kind === "sale" ? prod.selling_price : prod.cost_price) ?? 0,
                  },
                ]
              : [],
            discount: 0,
            charges: 0,
            amount_paid: 0,
            method: "Cash",
            notes: "",
          }
        : undefined;
    return (
      <>
        {head}
        <SaleForm
          key={fix?.id ?? "new"}
          mode={kind === "sale" ? "sale" : "stock_purchase"}
          products={l.products}
          people={kind === "sale" ? l.customers : l.suppliers}
          {...common}
          start={start ?? seeded}
          credit={first(q.credit) === "1"}
        />
      </>
    );
  }
  if (kind === "adjustment")
    return (
      <>
        {head}
        {c.canManage ? (
          <AdjustForm products={l.products.filter((p) => !p.is_service)} start={first(q.product)} today={c.today} />
        ) : (
          <Empty title="Only the owner or a manager can correct stock" />
        )}
      </>
    );
  if (kind === "refund") {
    const id = first(q.sale);
    const t = id && UUID.test(id) ? must(await c.db.rpc("get_transaction", { b: c.business.id, txn: id })) : null;
    if (!t?.sale || t.status !== "posted" || t.sale.is_opening) notFound();
    return (
      <>
        <PageHead
          title={`Refund ${t.txn_no}`}
          sub={t.customer ?? "Walk-in customer"}
          back={{ href: `/activity/${t.id}`, label: t.txn_no }}
        />
        <RefundForm
          saleId={t.sale.id}
          items={t.items}
          outstanding={t.sale.outstanding}
          back={`/activity/${t.id}`}
          {...common}
        />
      </>
    );
  }
  const people =
    kind === "payment"
      ? l.customers.filter((p) => p.outstanding)
      : kind === "supplier-payment"
        ? l.suppliers.filter((p) => p.outstanding)
        : l.customers;
  if (kind === "payment" && !people.length && !fix)
    return (
      <>
        {head}
        <Empty
          title="Nobody owes you money"
          action={
            <>
              <Button asChild>
                <Link href="/record/sale">Record a sale</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/record/debt">Add an old debt</Link>
              </Button>
            </>
          }
        >
          Payments clear a debt. If someone paid for new goods, record a sale instead.
        </Empty>
      </>
    );
  if (kind === "supplier-payment" && !people.length && !fix)
    return (
      <>
        {head}
        <Empty
          title="You do not owe any supplier"
          action={
            <Button asChild>
              <Link href="/record/purchase">Record a stock purchase</Link>
            </Button>
          }
        >
          When you buy stock and pay only part, the balance shows here.
        </Empty>
      </>
    );
  const start: MoneyStart = fix
    ? {
        date: fix.txn_date,
        amount: fix.amount,
        category: fix.expense?.category,
        description: fix.expense?.description ?? (kind === "expense" ? "" : fix.description),
        method: pay?.method,
        notes: fix.notes ?? "",
        corrects_id: fix.id,
        person: fix.customer_id ? { id: fix.customer_id, name: fix.customer } : null,
      }
    : { person, date: isDate(first(q.date)) ? first(q.date) : undefined };
  // While correcting a payment, its own amount is still available to allocate.
  if (fix && (kind === "payment" || kind === "supplier-payment")) {
    const id = fix.customer_id ?? fix.supplier_id,
      now = (kind === "payment" ? l.customers : l.suppliers).find((p) => p.id === id)?.outstanding ?? 0;
    start.person = { id, name: fix.customer ?? fix.supplier, outstanding: now + fix.amount };
  }
  const sale = first(q.sale);
  if (kind === "payment" && sale && UUID.test(sale)) {
    const t = must(await c.db.rpc("get_transaction", { b: c.business.id, txn: sale }));
    if (!t?.sale?.outstanding) notFound();
    start.sale_id = t.sale.id;
    start.amount = t.sale.outstanding;
    start.person = { id: t.customer_id, name: t.customer, outstanding: t.sale.outstanding };
    start.sale_label = `${t.customer} owes ${money(t.sale.outstanding, common.currency)} on ${t.txn_no}: ${t.description}`;
  }
  const map = {
    expense: "expense",
    payment: "customer_payment",
    debt: "debt",
    income: "other_income",
    "supplier-payment": "supplier_payment",
  } as const;
  return (
    <>
      {head}
      <MoneyForm
        kind={map[kind as keyof typeof map]}
        people={start.sale_id || (fix && start.person?.outstanding) ? [start.person!] : people}
        {...common}
        start={start}
        back={first(q.back)?.match(/^\/(?![/\\])/) ? first(q.back) : undefined}
      />
    </>
  );
}
