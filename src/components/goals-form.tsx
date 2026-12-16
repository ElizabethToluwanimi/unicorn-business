"use client";
import { useState } from "react";
import { saveGoals } from "@/app/actions/records";
import { symbol } from "@/lib/format";
import { toast } from "./toast";
import { Card, Notice } from "./ui/basics";
import { Button } from "./ui/button";
import { AmountField } from "./ui/field";
const F: [string, string][] = [
  ["sales", "Monthly sales target"],
  ["expenses", "Keep expenses under"],
  ["gross_profit", "Gross profit target"],
  ["cash_received", "Money to collect"],
];
export function GoalsForm({
  month,
  goals,
  currency,
}: {
  month: string;
  goals: Record<string, number>;
  currency: string;
}) {
  const [v, setV] = useState<Record<string, number | null>>(() =>
      Object.fromEntries(F.map(([k]) => [k, goals[k] ?? null])),
    ),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState<string | null>(null);
  return (
    <Card>
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr(null);
          const r = await saveGoals(
            month,
            F.map(([metric]) => ({ metric, target: v[metric] || null })).filter(
              (g) => g.target !== null || goals[g.metric],
            ),
          );
          setBusy(false);
          if (r.ok) toast("Goals saved");
          else setErr(r.error);
        }}
      >
        {F.map(([k, l], i) => (
          <AmountField
            key={k}
            label={l}
            optional={i > 0}
            prefix={symbol(currency)}
            value={v[k]}
            onValue={(x) => setV((a) => ({ ...a, [k]: x }))}
          />
        ))}
        {err && (
          <Notice tone="bad" className="sm:col-span-2">
            {err}
          </Notice>
        )}
        <Button type="submit" busy={busy} className="sm:col-span-2">
          Save goals
        </Button>
      </form>
    </Card>
  );
}
