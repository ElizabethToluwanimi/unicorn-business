"use client";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { date, money, shortMoney } from "@/lib/format";
import type { SeriesPoint } from "@/lib/types";

const AXIS = { fontSize: 12, fill: "#52607a" };
const META = {
  sales: ["Sales", "#12284c"],
  expenses: ["Expenses", "#b45f06"],
  gross_profit: ["Gross profit", "#17734a"],
} as const;
export function TrendChart({
  data,
  metric,
  currency,
  bucket,
}: {
  data: SeriesPoint[];
  metric: keyof typeof META;
  currency: string;
  bucket: string;
}) {
  const [label, color] = META[metric],
    total = data.reduce((n, d) => n + d[metric], 0);
  const tip = {
    contentStyle: { borderRadius: 8, border: "1px solid #dce2ea", fontSize: 14 },
    formatter: (v: unknown) => [money(Number(v), currency), label] as [string, string],
    labelFormatter: (d: unknown) =>
      bucket === "week"
        ? `Week of ${date(String(d))}`
        : bucket === "month"
          ? date(String(d)).slice(2)
          : date(String(d)),
  };
  const axes = [
    <CartesianGrid key="g" vertical={false} stroke="#e7ebf1" />,
    <XAxis
      key="x"
      dataKey="date"
      tick={AXIS}
      tickLine={false}
      axisLine={false}
      minTickGap={24}
      tickFormatter={(d: string) => date(d, false)}
    />,
    <YAxis
      key="y"
      tick={AXIS}
      tickLine={false}
      axisLine={false}
      width={58}
      tickFormatter={(v: number) => shortMoney(v, currency)}
    />,
  ];
  return (
    <figure aria-label={`${label}, ${money(total, currency)} in total`}>
      <div className="h-52 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {metric === "gross_profit" ? (
            <LineChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
              {axes}
              <Tooltip {...tip} />
              <Line dataKey={metric} stroke={color} strokeWidth={2.5} dot={data.length < 3} isAnimationActive={false} />
            </LineChart>
          ) : (
            <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
              {axes}
              <Tooltip {...tip} cursor={{ fill: "#e8edf6" }} />
              <Bar dataKey={metric} fill={color} radius={[3, 3, 0, 0]} maxBarSize={36} isAnimationActive={false} />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
/** Ranked amounts with the figure written out, so nothing depends on reading bar lengths. */
export function RankedBars({
  rows,
  currency,
  color = "#12284c",
}: {
  rows: { name: string; value: number; note?: string }[];
  currency: string;
  color?: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.name}>
          <div className="flex justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">
              {r.name}
              {r.note && <span className="text-muted">, {r.note}</span>}
            </span>
            <span className="shrink-0 font-semibold">{money(r.value, currency)}</span>
          </div>
          <div className="bg-page mt-1 h-2 rounded-sm">
            <div
              className="h-full rounded-sm"
              style={{ width: `${Math.max(0, (r.value / max) * 100)}%`, background: color }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
