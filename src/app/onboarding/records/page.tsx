import type { Metadata } from "next";
import Link from "next/link";
import { Camera, FileSpreadsheet, NotebookPen, Package, ReceiptText } from "lucide-react";
import { requireBusiness } from "@/lib/session";
export const metadata: Metadata = { title: "Your records" };
const Item = ({ href, icon: I, t, d }: { href: string; icon: typeof Camera; t: string; d: string }) => (
  <li>
    <Link
      href={href}
      className="border-line hover:bg-navy-soft flex min-h-16 items-center gap-4 border-b px-4 py-3 last:border-0"
    >
      <I className="text-navy size-6 shrink-0" aria-hidden />
      <span>
        <span className="block font-bold">{t}</span>
        <span className="text-muted block text-sm">{d}</span>
      </span>
    </Link>
  </li>
);
export default async function Page() {
  const c = await requireBusiness();
  return (
    <>
      <h1 className="text-navy text-2xl font-extrabold">Do you already have business records?</h1>
      <p className="text-muted mt-1 mb-6">{c.business.name} is ready. Pick where to start.</p>
      <h2 className="mb-2 font-bold">Yes, I have records</h2>
      <ul className="book mb-7">
        <Item href="/scan?kind=notebook" icon={Camera} t="Scan my notebook" d="Take photos of the pages" />
        <Item
          href="/import?type=xlsx"
          icon={FileSpreadsheet}
          t="Upload Excel"
          d="An .xlsx file of sales, expenses or products"
        />
        <Item href="/import?type=csv" icon={FileSpreadsheet} t="Upload CSV" d="Exported from another app" />
        <Item href="/scan?kind=receipt" icon={ReceiptText} t="Scan receipts" d="Photos or PDFs of things you bought" />
      </ul>
      <h2 className="mb-2 font-bold">No, I&apos;m starting fresh</h2>
      <ul className="book">
        <Item href="/record" icon={NotebookPen} t="Start recording" d="Record your first sale or expense" />
        <Item
          href="/inventory/new"
          icon={Package}
          t="Add what you sell first"
          d="Products and services, with their prices"
        />
      </ul>
      <p className="mt-6 text-center">
        <Link href="/home" className="text-link inline-flex min-h-11 items-center font-semibold">
          Skip for now
        </Link>
      </p>
    </>
  );
}
