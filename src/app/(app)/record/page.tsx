import type { Metadata } from "next";
import Link from "next/link";
import {
  Camera,
  HandCoins,
  PackagePlus,
  ReceiptText,
  ShoppingBag,
  Undo2,
  Wallet,
  BookMarked,
  ClipboardCheck,
  Truck,
  FileSpreadsheet,
  CalendarClock,
} from "lucide-react";
import { PageHead } from "@/components/ui/basics";
export const metadata: Metadata = { title: "Record activity" };
const Big = ({ href, icon: I, t, d }: { href: string; icon: typeof Camera; t: string; d: string }) => (
  <Link
    href={href}
    className="border-line hover:border-navy flex min-h-28 flex-col justify-between rounded-xl border bg-white p-4"
  >
    <I className="text-navy size-7" aria-hidden />
    <span>
      <span className="block text-lg font-bold">{t}</span>
      <span className="text-muted block text-sm">{d}</span>
    </span>
  </Link>
);
const Row = ({ href, icon: I, t, d }: { href: string; icon: typeof Camera; t: string; d: string }) => (
  <li>
    <Link href={href} className="border-line hover:bg-navy-soft flex min-h-16 items-center gap-4 border-b px-4 py-2.5">
      <I className="text-navy size-5 shrink-0" aria-hidden />
      <span>
        <span className="block font-semibold">{t}</span>
        <span className="text-muted block text-sm">{d}</span>
      </span>
    </Link>
  </li>
);
export default function Page() {
  return (
    <>
      <PageHead title="What happened?" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Big href="/record/sale" icon={ShoppingBag} t="Sale" d="You sold something" />
        <Big href="/record/expense" icon={Wallet} t="Expense" d="You spent money" />
        <Big href="/record/payment" icon={HandCoins} t="Customer paid" d="Someone cleared a debt" />
        <Big href="/scan" icon={Camera} t="Scan or say it" d="Notebook, receipt or quick note" />
      </div>
      <ul className="book mt-5 [&>li:last-child>a]:border-0">
        <Row href="/record/sale?credit=1" icon={CalendarClock} t="Credit sale" d="Goods taken now, paid for later" />
        <Row href="/record/purchase" icon={PackagePlus} t="Stock purchase" d="You bought goods to sell" />
        <Row href="/record/supplier-payment" icon={Truck} t="Paid a supplier" d="Money for goods you took on credit" />
        <Row href="/activity?type=all_sales" icon={Undo2} t="Refund or return" d="Open the sale, then choose Refund" />
        <Row
          href="/record/adjustment"
          icon={ClipboardCheck}
          t="Correct a stock count"
          d="Damaged, lost or counted again"
        />
        <Row href="/record/debt" icon={BookMarked} t="Old debt" d="Owed to you from before BizMind" />
        <Row href="/record/income" icon={ReceiptText} t="Other income" d="Money not from selling" />
        <Row href="/import" icon={FileSpreadsheet} t="Import a spreadsheet" d="Many records at once" />
      </ul>
    </>
  );
}
