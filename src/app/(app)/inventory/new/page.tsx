import type { Metadata } from "next";
import { ProductForm } from "@/components/product-form";
import { Empty, PageHead } from "@/components/ui/basics";
import { pickLists } from "@/lib/data";
import { must, requireBusiness } from "@/lib/session";
export const metadata: Metadata = { title: "Add product" };
export default async function Page() {
  const c = await requireBusiness(),
    l = await pickLists(c),
    cats = must(
      await c.db.from("product_categories").select("name").eq("business_id", c.business.id).order("name"),
    ) as { name: string }[];
  return (
    <>
      <PageHead title="Add a product or service" back={{ href: "/inventory", label: "Inventory" }} />
      {c.canManage ? (
        <ProductForm categories={cats.map((x) => x.name)} suppliers={l.suppliers} currency={c.business.currency} />
      ) : (
        <Empty title="Only the owner or a manager can add products" />
      )}
    </>
  );
}
