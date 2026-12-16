import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductForm } from "@/components/product-form";
import { PageHead } from "@/components/ui/basics";
import { pickLists } from "@/lib/data";
import { must, requireBusiness } from "@/lib/session";
import type { Product } from "@/lib/types";
export const metadata: Metadata = { title: "Edit product" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    c = await requireBusiness();
  if (!c.canManage) notFound();
  const p = (await c.db.from("product_list").select("*").eq("business_id", c.business.id).eq("id", id).maybeSingle())
    .data as Product | null;
  if (!p) notFound();
  const l = await pickLists(c),
    cats = must(
      await c.db.from("product_categories").select("name").eq("business_id", c.business.id).order("name"),
    ) as { name: string }[];
  return (
    <>
      <PageHead title={`Edit ${p.name}`} back={{ href: `/inventory/${id}`, label: p.name }} />
      <ProductForm
        product={p}
        categories={cats.map((x) => x.name)}
        suppliers={l.suppliers}
        currency={c.business.currency}
      />
    </>
  );
}
