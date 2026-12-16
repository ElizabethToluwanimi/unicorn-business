import type { Metadata } from "next";
import Link from "next/link";
import { AlertPrefs, MarkRead } from "@/components/alerts-ui";
import { Badge, Empty, PageHead, Section } from "@/components/ui/basics";
import { must, requireBusiness } from "@/lib/session";
export const metadata: Metadata = { title: "Alerts" };
export default async function Page() {
  const c = await requireBusiness();
  must(await c.db.rpc("refresh_alerts", { b: c.business.id }));
  const list = must(
    await c.db
      .from("notifications")
      .select("*")
      .eq("business_id", c.business.id)
      .order("resolved_at", { ascending: false, nullsFirst: true })
      .order("updated_at", { ascending: false })
      .limit(40),
  ) as {
    id: string;
    title: string;
    body: string;
    href: string | null;
    severity: string;
    read_at: string | null;
    resolved_at: string | null;
  }[];
  const live = list.filter((a) => !a.resolved_at),
    past = list.filter((a) => a.resolved_at).slice(0, 10);
  return (
    <>
      <PageHead title="Alerts">{live.some((a) => !a.read_at) && <MarkRead />}</PageHead>
      {live.length ? (
        <ul className="book">
          {live.map((a) => (
            <li key={a.id} className="border-line border-b px-4 py-3.5 last:border-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-bold">{a.title}</h2>
                {!a.read_at && <Badge tone="navy">New</Badge>}
                {a.severity === "critical" && <Badge tone="bad">Urgent</Badge>}
              </div>
              <p className="text-muted">{a.body}</p>
              <div className="-ml-3.5 flex gap-1">
                {a.href && (
                  <Link
                    href={a.href}
                    className="text-link inline-flex min-h-11 items-center px-3.5 text-sm font-semibold"
                  >
                    Open
                  </Link>
                )}
                {!a.read_at && <MarkRead id={a.id} />}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="Nothing needs your attention">
          BizMind will tell you here when a payment is late, stock runs low or something changes.
        </Empty>
      )}
      {past.length > 0 && (
        <Section title="Cleared">
          <ul className="book">
            {past.map((a) => (
              <li key={a.id} className="border-line text-muted border-b px-4 py-3 last:border-0">
                {a.title}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="What to tell me about">
        <AlertPrefs prefs={c.business.notification_prefs} canManage={c.canManage} />
      </Section>
    </>
  );
}
