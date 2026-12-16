import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { DocForm } from "@/components/docs/doc-form";
import { PageHead } from "@/components/ui/basics";
import { pickLists } from "@/lib/data";
import { must, requireBusiness } from "@/lib/session";
import type { DocItem, Quotation } from "@/lib/types";
export const metadata: Metadata = { title: "Edit quotation" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    c = await requireBusiness();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = (await c.db.from("quotations").select("*").eq("id", id).eq("business_id", c.business.id).maybeSingle())
    .data as Quotation | null;
  if (!d) notFound();
  if (d.status !== "draft") redirect(`/quotations/${id}`);
  const [l, items, people] = await Promise.all([
    pickLists(c),
    c.db.from("quotation_items").select("*").eq("quotation_id", id).order("position"),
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
      <PageHead title={`Edit ${d.number}`} back={{ href: `/quotations/${id}`, label: d.number }} />
      <DocForm
        kind="quotation"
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
