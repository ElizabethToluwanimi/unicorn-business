import type { Metadata } from "next";
import { TicketForm } from "@/components/settings-form";
import { Badge, Card, PageHead, Section } from "@/components/ui/basics";
import { must, requireBusiness } from "@/lib/session";
export const metadata: Metadata = { title: "Help and support" };
export default async function Page() {
  const c = await requireBusiness(),
    t = must(
      await c.db
        .from("support_tickets")
        .select("*")
        .eq("user_id", c.user.id)
        .order("created_at", { ascending: false })
        .limit(20),
    ) as { id: string; subject: string; message: string; status: string; reply: string | null }[];
  return (
    <div className="max-w-2xl">
      <PageHead title="Help and support" sub="Tell us what happened. We reply on this page." />
      <TicketForm />
      {t.length > 0 && (
        <Section title="Your messages">
          <ul className="space-y-3">
            {t.map((x) => (
              <li key={x.id}>
                <Card>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-bold">{x.subject}</h3>
                    <Badge tone={x.status === "answered" ? "good" : x.status === "open" ? "navy" : "neutral"}>
                      {{ open: "Waiting", answered: "Answered", closed: "Closed" }[x.status]}
                    </Badge>
                  </div>
                  <p className="text-muted mt-1 whitespace-pre-wrap">{x.message}</p>
                  {x.reply && (
                    <div className="bg-navy-soft mt-3 rounded-lg p-3">
                      <p className="text-sm font-semibold">BizMind replied</p>
                      <p className="whitespace-pre-wrap">{x.reply}</p>
                    </div>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
