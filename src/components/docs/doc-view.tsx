import type { BizDoc, Business, DocItem } from "@/lib/types";
import { date, money, qty } from "@/lib/format";
import { Figures } from "../ui/basics";
/** On-screen preview. The PDF is drawn from the same stored record. */
export function DocView({
  kind,
  doc: d,
  items,
  business: b,
}: {
  kind: "quotation" | "invoice";
  doc: BizDoc & {
    expiry_date?: string;
    due_date?: string;
    amount_paid?: number;
    credited?: number;
    outstanding?: number;
  };
  items: DocItem[];
  business: Business;
}) {
  const cur = b.currency,
    quote = kind === "quotation";
  return (
    <article
      className="border-line rounded-xl border bg-white p-5 sm:p-8"
      aria-label={`${quote ? "Quotation" : "Invoice"} preview`}
    >
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="min-w-0">
          {b.logo_path && (
            <img src="/api/files/logo" alt={`${b.name} logo`} className="mb-3 max-h-14 max-w-44 object-contain" />
          )}
          <p className="text-navy text-xl font-extrabold">{b.name}</p>
          {[b.address || b.location, b.phone, b.email, b.registration_info].filter(Boolean).map((x) => (
            <p key={x} className="text-muted text-sm">
              {x}
            </p>
          ))}
        </div>
        <div className="sm:text-right">
          <p className="text-navy text-2xl font-extrabold">{quote ? "Quotation" : "Invoice"}</p>
          <p className="font-bold">{d.number}</p>
        </div>
      </div>
      <div className="border-line my-5 flex flex-wrap justify-between gap-5 border-y py-4">
        <div>
          <p className="text-muted text-sm">{quote ? "Prepared for" : "Billed to"}</p>
          <p className="font-bold">{d.customer_name}</p>
          {d.customer_contact && <p>{d.customer_contact}</p>}
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-6 text-sm">
          <dt className="text-muted">Date</dt>
          <dd className="text-right font-semibold">{date(d.issue_date)}</dd>
          <dt className="text-muted">{quote ? "Valid until" : "Due date"}</dt>
          <dd className="text-right font-semibold">{date(quote ? d.expiry_date : d.due_date)}</dd>
        </dl>
      </div>
      <ul>
        {items.map((i, n) => (
          <li key={n} className="border-line flex justify-between gap-4 border-b py-3">
            <div className="min-w-0">
              <p className="font-semibold">{i.description}</p>
              <p className="text-muted text-sm">
                {qty(i.quantity)} × {money(i.unit_price, cur)}
              </p>
            </div>
            <p className="shrink-0 font-semibold">{money(i.line_total, cur)}</p>
          </li>
        ))}
      </ul>
      <div className="mt-3 sm:ml-auto sm:w-80">
        <Figures
          currency={cur}
          rows={[
            { label: "Subtotal", value: d.subtotal },
            d.discount > 0 && { label: "Discount", value: -d.discount },
            d.charges > 0 && { label: d.charges_label || "Additional charges", value: d.charges },
            d.tax > 0 && { label: `Tax (${d.tax_rate}%)`, value: d.tax },
            { label: "Total", value: d.total, strong: true },
            !quote && d.status === "issued" && { label: "Paid", value: d.amount_paid ?? 0 },
            !quote && d.status === "issued" && !!d.credited && { label: "Refunds and credits", value: -d.credited },
            !quote && d.status === "issued" && { label: "Balance due", value: d.outstanding ?? 0, strong: true },
          ]}
        />
      </div>
      {d.notes && (
        <div className="mt-5">
          <h2 className="font-bold">Notes</h2>
          <p className="whitespace-pre-wrap">{d.notes}</p>
        </div>
      )}
      {d.terms && (
        <div className="mt-4">
          <h2 className="font-bold">Terms and conditions</h2>
          <p className="text-sm whitespace-pre-wrap">{d.terms}</p>
        </div>
      )}
    </article>
  );
}
