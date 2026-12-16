"use client";
import { useState } from "react";
import { Download } from "lucide-react";
import { MONTH_NAMES } from "@/lib/format";
import { monthEnd } from "@/lib/periods";
import { Card, Notice } from "./ui/basics";
import { Button } from "./ui/button";
import { SelectField, TextField } from "./ui/field";
import { toast } from "./toast";
const W: [string, string][] = [
  ["all", "Everything (6 sheets)"],
  ["sales", "Sales"],
  ["expenses", "Expenses"],
  ["customers", "Customers"],
  ["inventory", "Inventory"],
  ["suppliers", "Suppliers"],
];
export function ExportForm({ today, from, to }: { today: string; from?: string; to?: string }) {
  const [mode, setMode] = useState<"month" | "range">(from && to ? "range" : "month"),
    [month, setMonth] = useState(Number(today.slice(5, 7))),
    [year, setYear] = useState(Number(today.slice(0, 4))),
    [a, setA] = useState(from ?? `${today.slice(0, 7)}-01`),
    [b, setB] = useState(to ?? today),
    [what, setWhat] = useState("all"),
    [format, setFormat] = useState("xlsx"),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState<string | null>(null);
  const fmt = what === "all" ? "xlsx" : format;
  const go = async () => {
    const s = mode === "month" ? `${year}-${String(month).padStart(2, "0")}-01` : a,
      e = mode === "month" ? monthEnd(s) : b;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(`/api/export?${new URLSearchParams({ from: s, to: e, what, format: fmt })}`);
      if (!r.ok) setErr((await r.json()).error);
      else {
        const url = URL.createObjectURL(await r.blob()),
          l = document.createElement("a");
        l.href = url;
        l.download = r.headers.get("content-disposition")?.match(/filename="(.+)"/)?.[1] ?? "records.xlsx";
        document.body.append(l);
        l.click();
        l.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        toast("File downloaded");
      }
    } catch {
      setErr("The download did not finish. Check your connection and try again.");
    }
    setBusy(false);
  };
  return (
    <Card className="max-w-xl">
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold">Period</legend>
          <div className="flex gap-2">
            {(
              [
                ["month", "A month"],
                ["range", "Between two dates"],
              ] as const
            ).map(([k, l]) => (
              <Button
                key={k}
                size="sm"
                variant={mode === k ? "primary" : "outline"}
                aria-pressed={mode === k}
                onClick={() => setMode(k)}
              >
                {l}
              </Button>
            ))}
          </div>
        </fieldset>
        {mode === "month" ? (
          <div className="grid grid-cols-2 gap-3">
            <SelectField label="Month" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {MONTH_NAMES.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </SelectField>
            <SelectField label="Year" value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {Array.from({ length: 8 }, (_, i) => Number(today.slice(0, 4)) - i).map((y) => (
                <option key={y}>{y}</option>
              ))}
            </SelectField>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <TextField label="From" type="date" value={a} max={b} onChange={(e) => setA(e.target.value)} required />
            <TextField label="To" type="date" value={b} min={a} onChange={(e) => setB(e.target.value)} required />
          </div>
        )}
        <SelectField label="What to download" value={what} onChange={(e) => setWhat(e.target.value)}>
          {W.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="File type"
          value={fmt}
          disabled={what === "all"}
          onChange={(e) => setFormat(e.target.value)}
          hint={what === "all" ? "Everything comes as one Excel file. Choose a single table for CSV." : undefined}
        >
          <option value="xlsx">Excel (.xlsx)</option>
          <option value="csv">CSV</option>
        </SelectField>
        {err && <Notice tone="bad">{err}</Notice>}
        <Button type="submit" busy={busy} className="w-full">
          {!busy && <Download className="size-5" aria-hidden />}Download
        </Button>
      </form>
    </Card>
  );
}
