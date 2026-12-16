import type { Metadata } from "next";
import { ExportForm } from "@/components/export-form";
import { PageHead } from "@/components/ui/basics";
import { first, type Query } from "@/lib/data";
import { isDate } from "@/lib/periods";
import { requireBusiness } from "@/lib/session";
export const metadata: Metadata = { title: "Download records" };
export default async function Page({ searchParams }: { searchParams: Query }) {
  const c = await requireBusiness(),
    q = await searchParams,
    f = first(q.from),
    t = first(q.to);
  return (
    <>
      <PageHead title="Download your records" sub="Your records are yours. Download them any time, on any plan." />
      <ExportForm today={c.today} from={isDate(f) ? f : undefined} to={isDate(t) ? t : undefined} />
      <p className="text-muted mt-4 max-w-xl text-sm">
        Sales, expenses and stock movements cover the period you choose. Customer and supplier balances are as they
        stand today.
      </p>
    </>
  );
}
