import type { Metadata } from "next";
import { DocForm } from "@/components/docs/doc-form";
import { PageHead } from "@/components/ui/basics";
import { pickLists } from "@/lib/data";
import { must, requireBusiness } from "@/lib/session";
export const metadata: Metadata = { title: "Create quotation" };
export default async function Page() {
  const c = await requireBusiness(),
    l = await pickLists(c),
    people = must(
      await c.db
        .from("customers")
        .select("id,name,phone")
        .eq("business_id", c.business.id)
        .is("archived_at", null)
        .order("name")
        .limit(1000),
    ) as { id: string; name: string; phone: string | null }[];
  return (
    <>
      <PageHead title="Create a quotation" back={{ href: "/quotations", label: "Quotations" }} />
      <DocForm
        kind="quotation"
        products={l.products}
        customers={people}
        currency={c.business.currency}
        today={c.today}
        validity={c.business.quote_validity_days}
        terms={c.business.default_terms ?? ""}
      />
    </>
  );
}
