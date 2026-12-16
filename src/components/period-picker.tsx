"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { PERIODS } from "@/lib/periods";
import { cn } from "@/lib/cn";
import { Button } from "./ui/button";
export function PeriodPicker({ value, from, to, today }: { value: string; from: string; to: string; today: string }) {
  const router = useRouter(),
    path = usePathname(),
    params = useSearchParams(),
    [pending, start] = useTransition();
  const [custom, setCustom] = useState(value === "custom"),
    [a, setA] = useState(from),
    [b, setB] = useState(to);
  const go = (x: Record<string, string>) => {
    const p = new URLSearchParams(params);
    ["period", "from", "to", "page"].forEach((k) => p.delete(k));
    Object.entries(x).forEach(([k, v]) => p.set(k, v));
    start(() => router.push(`${path}?${p}`, { scroll: false }));
  };
  const current = custom ? "custom" : value;
  return (
    <div className={cn("no-print", pending && "opacity-60")} aria-busy={pending}>
      <div role="group" aria-label="Period" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {PERIODS.map(([k, l]) => (
          <button
            key={k}
            type="button"
            aria-pressed={current === k}
            onClick={() => {
              if (k === "custom") setCustom(true);
              else {
                setCustom(false);
                go({ period: k });
              }
            }}
            className={cn(
              "min-h-11 shrink-0 rounded-lg px-3.5 text-sm font-semibold",
              current === k ? "bg-navy text-white" : "border-line text-navy hover:bg-navy-soft border bg-white",
            )}
          >
            {l}
          </button>
        ))}
      </div>
      {custom && (
        <form
          className="mt-2 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            go({ period: "custom", from: a, to: b });
          }}
        >
          <label className="text-sm font-semibold">
            From
            <input
              type="date"
              className="control mt-1"
              value={a}
              max={today}
              onChange={(e) => setA(e.target.value)}
              required
            />
          </label>
          <label className="text-sm font-semibold">
            To
            <input
              type="date"
              className="control mt-1"
              value={b}
              max={today}
              onChange={(e) => setB(e.target.value)}
              required
            />
          </label>
          <Button type="submit" variant="outline">
            Show
          </Button>
        </form>
      )}
    </div>
  );
}
