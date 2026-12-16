import { date, MONTH_NAMES } from "./format";
// All dates are ISO strings in the business's own time zone. Arithmetic is done in UTC so it never shifts a day.
const toUtc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => {
  const x = toUtc(d);
  x.setUTCDate(x.getUTCDate() + n);
  return iso(x);
};
export const diffDays = (a: string, b: string) => Math.round((toUtc(b).getTime() - toUtc(a).getTime()) / 864e5);
export const todayIn = (timeZone = "Africa/Lagos", now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
export const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
export const monthEnd = (d: string) => {
  const [y, m] = d.split("-").map(Number);
  return iso(new Date(Date.UTC(y, m, 0)));
};
export const isDate = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toUtc(s).getTime()) && iso(toUtc(s)) === s;
export const weekday = (d: string) => toUtc(d).getUTCDay() || 7; // ISO: Monday = 1

export type Period = {
  key: string;
  from: string;
  to: string;
  label: string;
  prev: { from: string; to: string; label: string };
};
export const PERIODS = [
  ["today", "Today"],
  ["week", "This week"],
  ["month", "This month"],
  ["last_month", "Last month"],
  ["custom", "Custom dates"],
] as const;

export function range(from: string, to: string, label?: string, key = "custom"): Period {
  const n = diffDays(from, to) + 1;
  return {
    key,
    from,
    to,
    label: label ?? (from === to ? date(from) : `${date(from, from.slice(0, 4) !== to.slice(0, 4))} – ${date(to)}`),
    prev: {
      from: addDays(from, -n),
      to: addDays(from, -1),
      label: n === 1 ? "the day before" : `the ${n} days before`,
    },
  };
}
/** "This" periods compare with the same number of days of the previous one, so a part-month is never compared with a full one. */
export function resolvePeriod(
  p: { period?: string; from?: string; to?: string },
  today: string,
  dflt = "month",
): Period {
  const key = p.period ?? (p.from || p.to ? "custom" : dflt);
  if (key === "today")
    return {
      ...range(today, today, "Today", key),
      prev: { from: addDays(today, -1), to: addDays(today, -1), label: "yesterday" },
    };
  if (key === "yesterday") {
    const y = addDays(today, -1);
    return range(y, y, "Yesterday", key);
  }
  if (key === "week" || key === "last_week") {
    const start = addDays(today, 1 - weekday(today) - (key === "last_week" ? 7 : 0)),
      end = key === "week" ? today : addDays(start, 6);
    return {
      key,
      from: start,
      to: end,
      label: key === "week" ? "This week" : "Last week",
      prev: {
        from: addDays(start, -7),
        to: addDays(end, -7),
        label: key === "week" ? "the same days last week" : "the week before",
      },
    };
  }
  if (key === "last_month") return monthPeriod(addDays(monthStart(today), -1), key, "Last month");
  if (key === "year") {
    const s = `${today.slice(0, 4)}-01-01`;
    return range(s, today, "This year", key);
  }
  if (key === "custom" && isDate(p.from) && isDate(p.to))
    return p.from <= p.to ? range(p.from, p.to) : range(p.to, p.from);
  const start = monthStart(today),
    ps = monthStart(addDays(start, -1)),
    pe = addDays(ps, diffDays(start, today));
  return {
    key: "month",
    from: start,
    to: today,
    label: "This month",
    prev: { from: ps, to: pe > monthEnd(ps) ? monthEnd(ps) : pe, label: "the same days last month" },
  };
}
export function monthPeriod(anyDay: string, key = "custom", label?: string): Period {
  const from = monthStart(anyDay),
    p = addDays(from, -1);
  return {
    key,
    from,
    to: monthEnd(anyDay),
    label: label ?? `${MONTH_NAMES[Number(from.slice(5, 7)) - 1]} ${from.slice(0, 4)}`,
    prev: { from: monthStart(p), to: p, label: "the month before" },
  };
}
export const bucketFor = (from: string, to: string) => {
  const n = diffDays(from, to);
  return n <= 45 ? "day" : n <= 200 ? "week" : "month";
};

/** Remaining days the business is open this month, counting today. */
export function openDaysLeft(today: string, openDays: number[]) {
  let n = 0;
  for (let d = today; d <= monthEnd(today); d = addDays(d, 1)) if (openDays.includes(weekday(d))) n++;
  return n;
}
export function change(now: number, before: number) {
  return before === 0 ? null : Math.round(((now - before) / Math.abs(before)) * 1000) / 10;
}
