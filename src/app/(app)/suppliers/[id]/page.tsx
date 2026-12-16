import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TxnList } from "@/components/txn-list";
import { Card, Empty, Figures, PageHead, Section } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { date } from "@/lib/format";
import { must, requireBusiness } from "@/lib/session";
import type { Supplier, TxnRow } from "@/lib/types";
export const metadata: Metadata = { title: "Supplier" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    c = await requireBusiness();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = (
    await c.db.from("supplier_balances").select("*").eq("business_id", c.business.id).eq("id", id).maybeSingle()
  ).data as Supplier | null;
  if (!s) notFound();
  const h = must(
    await c.db.rpc("search_transactions", { b: c.business.id, q: { supplier_id: id }, lim: 100, off: 0 }),
  ) as { rows: TxnRow[] };
  return (
    <>
      <PageHead
        title={s.name}
        back={{ href: "/suppliers", label: "Suppliers" }}
        sub={[s.phone, s.email].filter(Boolean).join(", ") || "No contact details yet"}
      >
        {s.outstanding > 0 && (
          <Button asChild size="sm">
            <Link href={`/record/supplier-payment?supplier=${id}&back=/suppliers/${id}`}>Record payment</Link>
          </Button>
        )}
        <Button asChild size="sm" variant="outline">
          <Link href={`/record/purchase?supplier=${id}`}>Buy stock</Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href={`/suppliers/${id}/edit`}>Edit</Link>
        </Button>
      </PageHead>
      <div className="grid items-start gap-5 lg:grid-cols-[20rem_1fr]">
        <Card>
          <Figures
            currency={c.business.currency}
            rows={[
              { label: "You owe", value: s.outstanding, strong: true, tone: s.outstanding ? "bad" : undefined },
              { label: "Total bought", value: s.total_purchases },
              { label: "Total paid", value: s.total_paid },
              { label: "Purchases", value: String(s.purchase_count) },
              { label: "Last purchase", value: date(s.last_purchase) },
            ]}
          />
          {s.products_supplied && (
            <p className="border-line border-t pt-3 text-sm">
              <span className="text-muted">Supplies: </span>
              {s.products_supplied}
            </p>
          )}
          {s.address && (
            <p className="mt-2 text-sm">
              <span className="text-muted">Address: </span>
              {s.address}
            </p>
          )}
        </Card>
        <Section title="History" className="mt-0">
          {h.rows.length ? (
            <TxnList rows={h.rows} currency={c.business.currency} />
          ) : (
            <Empty title="Nothing recorded with this supplier yet" />
          )}
        </Section>
      </div>
    </>
  );
}
