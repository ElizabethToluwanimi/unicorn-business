import type { Metadata } from "next";
import Link from "next/link";
import { MessageButton } from "@/components/message-box";
import { Empty, PageHead, Section } from "@/components/ui/basics";
import { all } from "@/lib/data";
import { date, money, plural } from "@/lib/format";
import { reengage, reminder, thankYou, whatsappNumber } from "@/lib/messages";
import { diffDays } from "@/lib/periods";
import { must, requireBusiness } from "@/lib/session";
import type { Customer, TxnRow } from "@/lib/types";
export const metadata: Metadata = { title: "Customer follow-up" };
export default async function Page() {
  const c = await requireBusiness(),
    b = c.business,
    people = await all<Customer>((a, z) =>
      c.db
        .from("customer_balances")
        .select("*")
        .eq("business_id", b.id)
        .is("archived_at", null)
        .order("last_purchase", { ascending: true, nullsFirst: false })
        .order("id")
        .range(a, z),
    );
  const days = (k: Customer) => (k.last_purchase ? diffDays(k.last_purchase, c.today) : 0),
    gap = (k: Customer) =>
      k.sale_count > 1 && k.first_purchase && k.last_purchase
        ? diffDays(k.first_purchase, k.last_purchase) / (k.sale_count - 1)
        : 0;
  const owing = people
      .filter((k) => k.overdue > 0)
      .sort((a, z) => z.overdue - a.overdue)
      .slice(0, 20),
    used = new Set(owing.map((k) => k.id));
  const quiet = people
    .filter(
      (k) =>
        !used.has(k.id) && k.sale_count >= 2 && (days(k) > 60 || (gap(k) >= 5 && days(k) > 2 * gap(k) && days(k) > 14)),
    )
    .sort((a, z) => z.total_purchases - a.total_purchases)
    .slice(0, 20);
  quiet.forEach((k) => used.add(k.id));
  const fresh = people.filter((k) => !used.has(k.id) && k.sale_count > 0 && days(k) >= 3 && days(k) <= 10).slice(-20);
  const items = new Map<string, string>();
  await Promise.all(
    [...quiet, ...fresh].map(async (k) => {
      const r = must(
        await c.db.rpc("search_transactions", {
          b: b.id,
          q: { customer_id: k.id, type: "all_sales", voided: false },
          lim: 1,
          off: 0,
        }),
      ) as { rows: TxnRow[] };
      const d = r.rows[0]?.description;
      if (d && !d.includes(",")) items.set(k.id, d.replace(/^[\d.,]+\s+/, ""));
    }),
  );
  const group = (
    title: string,
    why: string,
    list: Customer[],
    note: (k: Customer) => string,
    text: (k: Customer) => string,
  ) =>
    list.length > 0 && (
      <Section title={title}>
        <p className="text-muted -mt-2 mb-3">{why}</p>
        <ul className="book">
          {list.map((k) => (
            <li
              key={k.id}
              className="border-line flex items-center justify-between gap-3 border-b px-4 py-3 last:border-0"
            >
              <div className="min-w-0">
                <Link href={`/customers/${k.id}`} className="text-link font-semibold">
                  {k.name}
                </Link>
                <p className="text-muted text-sm">{note(k)}</p>
              </div>
              <MessageButton label="Write message" phone={whatsappNumber(k.phone, b.currency)} text={text(k)} />
            </li>
          ))}
        </ul>
      </Section>
    );
  return (
    <>
      <PageHead
        title="Customer follow-up"
        sub="Suggested messages, based on your records. You check and send each one yourself."
      />
      {!owing.length && !quiet.length && !fresh.length && (
        <Empty title="No follow-ups right now">
          As you record sales with customer names, BizMind will suggest who to remind, thank or invite back.
        </Empty>
      )}
      {group(
        "Remind about payment",
        "These customers have a balance past its due date.",
        owing,
        (k) => `${money(k.overdue, b.currency)} overdue`,
        (k) =>
          reminder({
            customer: k.name,
            business: b.name,
            outstanding: k.overdue,
            currency: b.currency,
            due: k.next_due,
            overdue: true,
          }),
      )}
      {group(
        "Invite back",
        "They have bought at least twice, and it has been longer than usual.",
        quiet,
        (k) => `Last bought ${date(k.last_purchase)}. ${plural(k.sale_count, "sale")} so far`,
        (k) => reengage({ customer: k.name, business: b.name, last: k.last_purchase, item: items.get(k.id) }),
      )}
      {group(
        "Say thank you",
        "They bought from you in the last few days.",
        fresh,
        (k) => `Bought on ${date(k.last_purchase)}`,
        (k) => thankYou({ customer: k.name, business: b.name, item: items.get(k.id) }),
      )}
    </>
  );
}
