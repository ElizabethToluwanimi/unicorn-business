import { Card, Figures, PageHead, Section } from "@/components/ui/basics";
import { money } from "@/lib/format";
import { must, requireAdmin } from "@/lib/session";
import { DailyChart } from "@/components/daily-chart";
export default async function Page() {
  const c = await requireAdmin(),
    o = must(await c.db.rpc("admin_overview"));
  const n = (v: number) => v.toLocaleString("en-NG"),
    pc = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "None yet");
  return (
    <>
      <PageHead title="Overview" sub="Accounts and usage only. Business records are private and are not shown here." />
      <div className="grid items-start gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card>
          <h2 className="font-bold">People</h2>
          <Figures
            currency="NGN"
            rows={[
              { label: "Registered users", value: n(o.users), strong: true },
              { label: "Joined in 30 days", value: n(o.users_30d) },
              { label: "Businesses", value: n(o.businesses) },
              { label: "Active in 7 days", value: n(o.active_7d) },
              { label: "Records added in 30 days", value: n(o.transactions_30d) },
            ]}
          />
        </Card>
        <Card>
          <h2 className="font-bold">Revenue</h2>
          <Figures
            currency="NGN"
            rows={[
              { label: "Last 30 days", value: money(o.revenue_kobo_30d / 100), strong: true },
              { label: "All time", value: money(o.revenue_kobo_all / 100) },
              ...o.plans.map((p: { name: string; count: number }) => ({ label: `On ${p.name}`, value: n(p.count) })),
            ]}
          />
        </Card>
        <Card>
          <h2 className="font-bold">Needs attention</h2>
          <Figures
            currency="NGN"
            rows={[
              { label: "Open support messages", value: n(o.open_tickets), strong: true },
              { label: "Errors in 24 hours", value: n(o.errors_24h) },
            ]}
          />
        </Card>
        <Card>
          <h2 className="font-bold">AI, last 30 days</h2>
          <Figures
            currency="NGN"
            rows={[
              { label: "Calls", value: n(o.ai_30d.calls) },
              { label: "Failed", value: n(o.ai_30d.failed) },
              { label: "Tokens in", value: n(o.ai_30d.input_tokens) },
              { label: "Tokens out", value: n(o.ai_30d.output_tokens) },
            ]}
          />
        </Card>
        <Card>
          <h2 className="font-bold">Scanning, last 30 days</h2>
          <Figures
            currency="NGN"
            rows={[
              { label: "Documents and notes", value: n(o.scans_30d.documents) },
              { label: "Could not be read", value: n(o.scans_30d.failed) },
              { label: "Records found", value: n(o.extractions_30d.found) },
              {
                label: "Confirmed by owners",
                value: pc(o.extractions_30d.confirmed, o.extractions_30d.confirmed + o.extractions_30d.rejected),
              },
            ]}
          />
        </Card>
      </div>
      <Section title="Records added each day">
        <Card>
          <DailyChart data={o.daily} k="records" />
        </Card>
      </Section>
      <Section title="New accounts each day">
        <Card>
          <DailyChart data={o.daily} k="signups" />
        </Card>
      </Section>
    </>
  );
}
