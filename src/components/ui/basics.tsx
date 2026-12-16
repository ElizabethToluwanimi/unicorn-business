import Link from "next/link";
import { AlertTriangle, ArrowLeft, CheckCircle2, Info, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { money } from "@/lib/format";

type Tone = "neutral" | "good" | "warn" | "bad" | "navy";
const TONE: Record<Tone, string> = {
  neutral: "bg-page text-muted",
  good: "bg-good-soft text-good",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
  navy: "bg-navy-soft text-navy",
};
export const Badge = ({
  tone = "neutral",
  children,
  className,
}: {
  tone?: Tone;
  children: React.ReactNode;
  className?: string;
}) => (
  <span
    className={cn(
      "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
      TONE[tone],
      className,
    )}
  >
    {children}
  </span>
);
const ICON = { neutral: Info, navy: Info, good: CheckCircle2, warn: AlertTriangle, bad: XCircle };
export function Notice({
  tone = "neutral",
  children,
  className,
}: {
  tone?: Tone;
  children: React.ReactNode;
  className?: string;
}) {
  const I = ICON[tone];
  return (
    <div
      role={tone === "bad" ? "alert" : "status"}
      className={cn(
        "flex gap-2.5 rounded-lg px-3.5 py-3 text-sm",
        TONE[tone],
        tone === "neutral" && "border-line text-ink border bg-white",
        className,
      )}
    >
      <I className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("border-line min-w-0 rounded-xl border bg-white p-4 sm:p-5", className)} {...p} />
);
export function PageHead({
  title,
  back,
  sub,
  children,
}: {
  title: string;
  back?: { href: string; label: string };
  sub?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="mb-5">
      {back && (
        <Link
          href={back.href}
          className="text-link mb-1 -ml-1 inline-flex min-h-11 items-center gap-1.5 rounded px-1 text-sm font-semibold"
        >
          <ArrowLeft className="size-4" aria-hidden />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-navy text-2xl font-extrabold tracking-tight sm:text-[1.75rem]">{title}</h1>
          {sub && <div className="text-muted mt-1">{sub}</div>}
        </div>
        {children && <div className="no-print flex flex-wrap gap-2">{children}</div>}
      </div>
    </header>
  );
}
export const Section = ({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) => (
  <section className={cn("mt-7", className)}>
    <div className="mb-3 flex min-h-8 items-center justify-between gap-3">
      <h2 className="text-lg font-bold">{title}</h2>
      {action}
    </div>
    {children}
  </section>
);
export const Empty = ({
  title,
  children,
  action,
}: {
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) => (
  <div className="rounded-xl border border-dashed border-[#b9c3d1] bg-white px-5 py-9 text-center">
    <p className="font-bold">{title}</p>
    {children && <p className="text-muted mx-auto mt-1 max-w-md">{children}</p>}
    {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
  </div>
);
/** Label and figure pairs on ruled lines. Used for every set of totals in the app. */
export function Figures({
  rows,
  currency,
}: {
  currency: string;
  rows: (
    | {
        label: React.ReactNode;
        value: number | string | null;
        note?: React.ReactNode;
        strong?: boolean;
        tone?: "good" | "bad";
      }
    | false
    | null
    | undefined
  )[];
}) {
  return (
    <dl>
      {rows
        .filter((r) => !!r)
        .map((r, i) => (
          <div
            key={i}
            className={cn(
              "border-line flex items-baseline justify-between gap-4 border-b py-2.5 last:border-b-0",
              r.strong && "font-bold",
            )}
          >
            <dt className={cn("min-w-0", !r.strong && "text-muted")}>
              {r.label}
              {r.note && <span className="text-muted block text-sm font-normal">{r.note}</span>}
            </dt>
            <dd
              className={cn(
                "shrink-0 text-right",
                r.tone === "bad" && "text-bad",
                r.tone === "good" && "text-good",
                !r.strong && "font-semibold",
              )}
            >
              {typeof r.value === "number" ? money(r.value, currency) : (r.value ?? "—")}
            </dd>
          </div>
        ))}
    </dl>
  );
}
const PAY: Record<string, [Tone, string]> = {
  paid: ["good", "Paid"],
  partial: ["warn", "Part paid"],
  unpaid: ["warn", "Not paid"],
  due: ["warn", "Due"],
  overdue: ["bad", "Overdue"],
  draft: ["neutral", "Draft"],
  void: ["neutral", "Void"],
  voided: ["neutral", "Voided"],
  sent: ["navy", "Sent"],
  accepted: ["good", "Accepted"],
  rejected: ["bad", "Rejected"],
  expired: ["warn", "Expired"],
  converted: ["good", "Invoiced"],
};
export const StatusBadge = ({ status }: { status: string | null | undefined }) => {
  if (!status) return null;
  const [t, l] = PAY[status] ?? ["neutral", status];
  return <Badge tone={t}>{l}</Badge>;
};
export function Pager({
  page,
  size,
  total,
  href,
}: {
  page: number;
  size: number;
  total: number;
  href: (p: number) => string;
}) {
  const pages = Math.ceil(total / size);
  if (pages <= 1) return null;
  const a =
    "inline-flex min-h-11 items-center rounded-lg border border-line bg-white px-4 text-sm font-semibold text-navy";
  return (
    <nav aria-label="Pages" className="text-muted mt-4 flex items-center justify-between gap-3 text-sm">
      {page > 1 ? (
        <Link className={a} href={href(page - 1)}>
          Newer
        </Link>
      ) : (
        <span />
      )}
      <span>
        Page {page} of {pages}
      </span>
      {page < pages ? (
        <Link className={a} href={href(page + 1)}>
          Older
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
