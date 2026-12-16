import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { QuoteActions, ShareDoc } from "@/components/docs/doc-actions";
import { DocView } from "@/components/docs/doc-view";
import { Notice, PageHead, StatusBadge } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { date, money } from "@/lib/format";
import { must, requireBusiness } from "@/lib/session";
import type { DocItem, Quotation } from "@/lib/types";
export const metadata: Metadata = { title: "Quotation" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    c = await requireBusiness();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = (await c.db.from("quotations").select("*").eq("id", id).eq("business_id", c.business.id).maybeSingle())
    .data as Quotation | null;
  if (!d) notFound();
  const items = must(
    await c.db.from("quotation_items").select("*").eq("quotation_id", id).order("position"),
  ) as DocItem[];
  return (
    <>
      <PageHead
        title={d.number}
        back={{ href: "/quotations", label: "Quotations" }}
        sub={
          <span className="flex items-center gap-2">
            {d.customer_name}
            <StatusBadge status={d.status} />
          </span>
        }
      >
        <ShareDoc
          kind="quotation"
          id={id}
          number={d.number}
          draft={d.status === "draft"}
          message={`Hello ${d.customer_name.split(" ")[0]}, here is your quotation ${d.number} for ${money(d.total, c.business.currency)}, valid until ${date(d.expiry_date)}. ${c.business.name}`}
        />
        {d.status === "draft" && (
          <Button asChild size="sm" variant="outline">
            <Link href={`/quotations/${id}/edit`}>Edit</Link>
          </Button>
        )}
      </PageHead>
      {d.expiry_date < c.today && ["draft", "sent"].includes(d.status) && (
        <Notice tone="warn" className="mb-4">
          This quotation passed its valid date on {date(d.expiry_date)}. Mark it as expired, or duplicate it with a new
          date.
        </Notice>
      )}
      <div className="no-print mb-5 flex flex-wrap gap-2">
        <QuoteActions id={id} status={d.status} />
      </div>
      <DocView kind="quotation" doc={d} items={items} business={c.business} />
    </>
  );
}
