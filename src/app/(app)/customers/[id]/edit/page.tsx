import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PersonForm } from "@/components/person-form";
import { PageHead } from "@/components/ui/basics";
import { requireBusiness } from "@/lib/session";
export const metadata: Metadata = { title: "Edit customer" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    c = await requireBusiness();
  const { data } = await c.db.from("customers").select("*").eq("business_id", c.business.id).eq("id", id).maybeSingle();
  if (!data) notFound();
  return (
    <>
      <PageHead title={`Edit ${data.name}`} back={{ href: `/customers/${id}`, label: data.name }} />
      <PersonForm kind="customers" person={data} canManage={c.canManage} />
    </>
  );
}
