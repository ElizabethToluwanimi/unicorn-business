import Link from "next/link";
import { date, money, TXN_LABEL } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { TxnRow } from "@/lib/types";
import { StatusBadge } from "./ui/basics";
// Green means money received, so a credit sale stays neutral until it is paid.
const IN = ["sale", "customer_payment", "other_income"],
  OUT = ["expense", "refund", "supplier_payment", "stock_purchase"];
/** Entries on ruled lines with the date in the margin, like the record book it replaces. The date shows once per day. */
export function TxnList({ rows, currency }: { rows: TxnRow[]; currency: string }) {
  return (
    <ul className="book">
      {rows.map((t, i) => {
        const same = i > 0 && rows[i - 1].txn_date === t.txn_date,
          void_ = t.status === "voided";
        const [d, m] = date(t.txn_date, false).split(" ");
        const who = t.customer ?? t.supplier;
        return (
          <li key={t.id} className="book-row hover:bg-navy-soft relative">
            <div className="book-date" aria-hidden={same}>
              {!same && (
                <>
                  <span className="text-ink text-lg font-bold">{d}</span>
                  {m}
                  <span className="sr-only">{t.txn_date.slice(0, 4)}</span>
                </>
              )}
            </div>
            <div className="min-w-0 px-3 py-3">
              <Link href={`/activity/${t.id}`} className="font-semibold after:absolute after:inset-0">
                <span className={cn("line-clamp-2", void_ && "text-muted line-through")}>
                  {t.description || TXN_LABEL[t.type]}
                </span>
              </Link>
              <p className="text-muted mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span>
                  {TXN_LABEL[t.type]}
                  {who && !t.description.includes(who) ? `, ${who}` : ""}
                </span>
                {void_ ? (
                  <StatusBadge status="voided" />
                ) : (
                  t.payment_status && t.payment_status !== "paid" && <StatusBadge status={t.payment_status} />
                )}
              </p>
            </div>
            <div className="flex flex-col items-end justify-center py-3 pr-4 text-right">
              <span
                className={cn(
                  "font-bold",
                  void_
                    ? "text-muted line-through"
                    : IN.includes(t.type)
                      ? "text-good"
                      : OUT.includes(t.type) && "text-ink",
                )}
              >
                {OUT.includes(t.type) ? "−" : ""}
                {money(t.amount, currency)}
              </span>
              {!void_ && !!t.outstanding && (
                <span className="text-muted text-sm">{money(t.outstanding, currency)} left</span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
