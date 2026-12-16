import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { DocForm } from "@/components/docs/doc-form";
import { PageHead } from "@/components/ui/basics";
import { pickLists } from "@/lib/data";
import { must, requireBusiness } from "@/lib/session";
import type { DocItem, Invoice } from "@/lib/types";
export const metadata: Metadata = { title: "Edit invoice" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    c = await requireBusiness();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = (await c.db.from("invoice_list").select("*").eq("id", id).eq("business_id", c.business.id).maybeSingle())
    .data as Invoice | null;
  if (!d) notFound();
  if (d.status !== "draft") redirect(`/invoices/${id}`);
  const [l, items, people] = await Promise.all([
    pickLists(c),
    c.db.from("invoice_items").select("*").eq("invoice_id", id).order("position"),
    c.db
      .from("customers")
      .select("id,name,phone")
      .eq("business_id", c.business.id)
      .is("archived_at", null)
      .order("name")
      .limit(1000),
  ]);
  return (
    <>
      <PageHead title={`Edit ${d.number}`} back={{ href: `/invoices/${id}`, label: d.number }} />
      <DocForm
        kind="invoice"
        doc={d}
        items={must(items) as DocItem[]}
        products={l.products}
        customers={must(people) as { id: string; name: string; phone: string | null }[]}
        currency={c.business.currency}
        today={c.today}
      />
    </>
  );
}
