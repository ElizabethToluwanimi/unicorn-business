"use client";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { date } from "@/lib/format";
export function DailyChart({
  data,
  k,
}: {
  data: { date: string; signups: number; records: number }[];
  k: "signups" | "records";
}) {
  return (
    <div className="h-44">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid vertical={false} stroke="#e7ebf1" />
          <XAxis
            dataKey="date"
            tickFormatter={(d: string) => date(d, false)}
            tick={{ fontSize: 12, fill: "#52607a" }}
            tickLine={false}
            axisLine={false}
            minTickGap={24}
          />
          <YAxis
            allowDecimals={false}
            width={36}
            tick={{ fontSize: 12, fill: "#52607a" }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            labelFormatter={(d) => date(String(d))}
            formatter={(v) => [String(v), k === "signups" ? "New accounts" : "Records"] as [string, string]}
          />
          <Bar dataKey={k} fill="#12284c" radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
