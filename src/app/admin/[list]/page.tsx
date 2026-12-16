import { notFound } from "next/navigation";
import { PlanForm, PlatformSettings, SuspendUser, TicketReply } from "@/components/admin-ui";
import { SearchBar } from "@/components/search-bar";
import { Badge, Card, Empty, PageHead, StatusBadge } from "@/components/ui/basics";
import { first, type Query } from "@/lib/data";
import { date, money } from "@/lib/format";
import { must, requireAdmin } from "@/lib/session";
const T: Record<string, string> = {
  users: "Users",
  businesses: "Businesses",
  payments: "Payments",
  plans: "Plans",
  tickets: "Support",
  errors: "System errors",
  settings: "Settings",
  audit: "Admin history",
};
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ list: string }>;
  searchParams: Query;
}) {
  const { list } = await params;
  if (!T[list]) notFound();
  const c = await requireAdmin(),
    q = first((await searchParams).q);
  const rows = must(
    await c.db.rpc("admin_list", { what: list, q: q ?? null, lim: 100, off: 0 }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the shape depends on which list was asked for
  ) as any[];
  const when = (s: string | null) =>
    s
      ? new Date(s).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" })
      : "Never";
  const search = ["users", "businesses", "tickets", "errors"].includes(list);
  const table = (heads: string[], cells: (r: (typeof rows)[0]) => React.ReactNode[]) => (
    <div className="border-line overflow-x-auto rounded-xl border bg-white">
      <table className="w-full min-w-[46rem] text-left text-sm">
        <thead className="border-line text-muted border-b">
          <tr>
            {heads.map((h) => (
              <th key={h} className="px-4 py-3 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id ?? i} className="border-line border-b align-top last:border-0">
              {cells(r).map((x, j) => (
                <td key={j} className="px-4 py-3">
                  {x}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <>
      <PageHead title={T[list]} />
      {search && (
        <SearchBar
          path={`/admin/${list}`}
          q={q}
          placeholder={list === "errors" ? "Message or area" : "Name or email"}
        />
      )}
      {list === "settings" ? (
        <PlatformSettings
          provider={rows.find((r) => r.key === "ai_provider")?.value ?? "auto"}
          signups={rows.find((r) => r.key === "signups_open")?.value !== false}
          gemini={!!process.env.GEMINI_API_KEY}
          openai={!!process.env.OPENAI_API_KEY}
        />
      ) : !rows.length ? (
        <Empty title={q ? "Nothing matches" : "Nothing here yet"} />
      ) : list === "users" ? (
        table(["Name", "Contact", "Joined", "Businesses", ""], (r) => [
          <strong key="n">
            {r.full_name || "No name"}
            {r.is_admin && (
              <Badge tone="navy" className="ml-2">
                Admin
              </Badge>
            )}
            {r.suspended_at && (
              <Badge tone="bad" className="ml-2">
                Suspended
              </Badge>
            )}
          </strong>,
          <>
            {r.email}
            <br />
            {r.phone}
          </>,
          date(r.created_at),
          r.businesses,
          r.id !== c.user.id && (
            <SuspendUser key="s" id={r.id} name={r.full_name || r.email} suspended={!!r.suspended_at} />
          ),
        ])
      ) : list === "businesses" ? (
        table(["Business", "Owner", "Plan", "Records", "This month", "Last activity"], (r) => [
          <>
            <strong>{r.name}</strong>
            <br />
            {[r.category, r.location].filter(Boolean).join(", ")}
          </>,
          r.owner_email,
          <>
            {r.plan_code}, {r.subscription_status}
            {r.current_period_end && (
              <>
                <br />
                to {date(r.current_period_end)}
              </>
            )}
          </>,
          r.records,
          <>
            {r.scans_this_month} scans
            <br />
            {r.questions_this_month} questions
          </>,
          when(r.last_activity),
        ])
      ) : list === "payments" ? (
        table(["Date", "Business", "Plan", "Amount", "Reference", "Status"], (r) => [
          when(r.paid_at ?? r.created_at),
          r.business ?? "Deleted",
          r.plan_code,
          <strong key="a">{money(r.amount_kobo / 100)}</strong>,
          r.reference,
          r.status === "success" ? "Paid" : <StatusBadge key="s" status="rejected" />,
        ])
      ) : list === "errors" ? (
        table(["When", "Area", "Message"], (r) => [
          when(r.created_at),
          r.area,
          <>
            {r.message}
            {r.detail && <span className="text-muted block">{r.detail}</span>}
          </>,
        ])
      ) : list === "audit" ? (
        table(["When", "Who", "Action", "Details"], (r) => [
          when(r.created_at),
          r.email,
          r.action.replace(/_/g, " "),
          <code key="d" className="text-xs break-all">
            {JSON.stringify(r.after)}
          </code>,
        ])
      ) : list === "plans" ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {rows.map((p) => (
            <PlanForm key={p.code} p={p} />
          ))}
        </div>
      ) : (
        <ul className="space-y-4">
          {rows.map((t) => (
            <li key={t.id}>
              <Card>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-bold">{t.subject}</h2>
                    <p className="text-muted text-sm">
                      {t.full_name}, {t.email}
                      {t.business && `, ${t.business}`}. {when(t.created_at)}
                    </p>
                  </div>
                  <Badge tone={t.status === "open" ? "warn" : t.status === "answered" ? "good" : "neutral"}>
                    {t.status === "open" ? "Open" : t.status === "answered" ? "Answered" : "Closed"}
                  </Badge>
                </div>
                <p className="mt-2 whitespace-pre-wrap">{t.message}</p>
                <TicketReply id={t.id} reply={t.reply} status={t.status} />
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
