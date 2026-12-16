import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, HelpCircle, XCircle } from "lucide-react";
import { PageHead } from "@/components/ui/basics";
import { all } from "@/lib/data";
import { businessHealth } from "@/lib/health";
import { addDays, range } from "@/lib/periods";
import { must, requireBusiness } from "@/lib/session";
import type { Customer, Summary } from "@/lib/types";
export const metadata: Metadata = { title: "Business health" };
const S = {
  healthy: ["Healthy", "text-good", CheckCircle2],
  attention: ["Needs attention", "text-warn", AlertTriangle],
  critical: ["Critical", "text-bad", XCircle],
  unknown: ["Not enough records", "text-muted", HelpCircle],
} as const;
export default async function Page() {
  const c = await requireBusiness(),
    b = c.business.id,
    p = range(addDays(c.today, -29), c.today, "Last 30 days");
  const [now, before, people] = await Promise.all([
    c.db.rpc("report_summary", { b, f: p.from, t: p.to }),
    c.db.rpc("report_summary", { b, f: p.prev.from, t: p.prev.to }),
    all<Customer>((x, z) =>
      c.db.from("customer_balances").select("id,sale_count,last_purchase").eq("business_id", b).order("id").range(x, z),
    ),
  ]);
  const cut = addDays(c.today, -60),
    repeat = people.filter((k) => k.sale_count >= 2),
    list = businessHealth(
      must(now) as Summary,
      must(before) as Summary,
      {
        active: people.filter((k) => k.last_purchase && k.last_purchase >= p.from).length,
        repeat: repeat.length,
        inactive: repeat.filter((k) => k.last_purchase! < cut).length,
      },
      c.business.currency,
      "the 30 days before",
    );
  return (
    <>
      <PageHead title="Business health" sub="The last 30 days, compared with the 30 days before." />
      <ul className="book">
        {list.map((i) => {
          const [l, t, I] = S[i.status];
          return (
            <li key={i.key} className="border-line border-b p-4 last:border-0 sm:p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex min-w-0 gap-3">
                  <I className={`mt-0.5 size-6 shrink-0 ${t}`} aria-hidden />
                  <div>
                    <h2 className="font-bold">{i.title}</h2>
                    <p className={`text-sm font-semibold ${t}`}>{l}</p>
                  </div>
                </div>
                <p className="text-xl font-extrabold">{i.value}</p>
              </div>
              <p className="mt-2 sm:ml-9">{i.reason}</p>
              <details className="text-muted mt-1 text-sm sm:ml-9">
                <summary className="inline-flex min-h-9 cursor-pointer items-center">How this is decided</summary>
                <p>{i.rule}</p>
              </details>
              {i.status !== "healthy" && i.status !== "unknown" && (
                <Link href={i.href} className="text-link inline-flex min-h-11 items-center font-semibold sm:ml-9">
                  See what to do
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-muted mt-4 text-sm">
        There is no overall score. Each line is judged by its own rule, using only your records.
      </p>
    </>
  );
}
