"use client";
import { useState } from "react";
import { markAlertsRead } from "@/app/actions/records";
import { saveNotificationPrefs } from "@/app/actions/account";
import { toast } from "./toast";
import { Button } from "./ui/button";
export function MarkRead({ id }: { id?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      variant={id ? "quiet" : "outline"}
      busy={busy}
      onClick={async () => {
        setBusy(true);
        const r = await markAlertsRead(id);
        setBusy(false);
        if (!r.ok) toast(r.error);
      }}
    >
      {id ? "Mark as read" : "Mark all as read"}
    </Button>
  );
}
const P: [string, string, string][] = [
  ["overdue", "Late payments", "A customer's due date has passed"],
  ["low_stock", "Low stock", "A product reaches the level you set"],
  ["sales_drop", "Sales drop", "The last 7 days are 30% below your 4-week average"],
  ["expense_spike", "High spending", "A category is 1.5 times its 3-month average"],
  ["inactive_customers", "Quiet customers", "Repeat customers who have not bought in 60 days"],
  ["monthly_report", "Monthly report", "Last month's report is ready"],
];
export function AlertPrefs({ prefs, canManage }: { prefs: Record<string, boolean>; canManage: boolean }) {
  const [v, setV] = useState(prefs);
  return (
    <ul className="book">
      {P.map(([k, t, d]) => (
        <li key={k} className="border-line border-b last:border-0">
          <label className="flex min-h-16 cursor-pointer items-center justify-between gap-4 px-4 py-3">
            <span>
              <span className="block font-semibold">{t}</span>
              <span className="text-muted block text-sm">{d}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="accent-navy size-6 shrink-0"
              disabled={!canManage}
              checked={v[k] !== false}
              onChange={async (e) => {
                const old = v,
                  next = { ...v, [k]: e.target.checked };
                setV(next);
                const r = await saveNotificationPrefs(next);
                if (!r.ok) {
                  setV(old);
                  toast(r.error);
                }
              }}
            />
          </label>
        </li>
      ))}
    </ul>
  );
}
