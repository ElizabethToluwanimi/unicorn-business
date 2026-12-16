"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { SendHorizontal } from "lucide-react";
import { ask, type AskReply } from "@/app/actions/ask";
import { Card, Notice } from "./ui/basics";
import { Button } from "./ui/button";
const EX = [
  "How did my business perform this month?",
  "Who owes me money?",
  "Which product sells the most?",
  "Why did my expenses increase?",
  "Which products should I restock?",
  "How much did I make last week?",
];
type Turn = { id: number; q: string; a?: AskReply; e?: string };
export function Ask() {
  const [turns, setTurns] = useState<Turn[]>([]),
    [q, setQ] = useState(""),
    [busy, setBusy] = useState(false),
    end = useRef<HTMLDivElement>(null),
    n = useRef(0);
  const go = async (text: string) => {
    const t = text.trim();
    if (!t || busy) return;
    const id = ++n.current;
    setQ("");
    setBusy(true);
    setTurns((x) => [...x, { id, q: t }]);
    requestAnimationFrame(() => end.current?.scrollIntoView({ block: "end", behavior: "smooth" }));
    let p: Partial<Turn>;
    try {
      const r = await ask(t);
      p = r.ok ? { a: r.data } : { e: r.error };
    } catch {
      p = { e: "We could not reach BizMind. Check your connection and ask again." };
    }
    setTurns((x) => x.map((y) => (y.id === id ? { ...y, ...p } : y)));
    setBusy(false);
    requestAnimationFrame(() => end.current?.scrollIntoView({ block: "end", behavior: "smooth" }));
  };
  return (
    <div>
      <div className="space-y-5" aria-live="polite">
        {!turns.length && (
          <Card>
            <h2 className="font-bold">Try one of these</h2>
            <ul className="mt-1">
              {EX.map((x) => (
                <li key={x} className="border-line border-b last:border-0">
                  <button
                    type="button"
                    onClick={() => void go(x)}
                    className="text-link min-h-12 w-full text-left font-semibold"
                  >
                    {x}
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {turns.map((t) => (
          <div key={t.id} className="space-y-3">
            <p className="bg-navy ml-auto w-fit max-w-[85%] rounded-xl rounded-br-sm px-4 py-2.5 text-white">{t.q}</p>
            {t.e ? (
              <Notice tone="bad">{t.e}</Notice>
            ) : t.a ? (
              <Card>
                <p className="text-lg leading-relaxed">{t.a.text}</p>
                {t.a.facts.length > 0 && (
                  <dl className="border-line mt-4 border-t">
                    {t.a.facts.map((f, i) => (
                      <div
                        key={i}
                        className="border-line flex items-baseline justify-between gap-4 border-b py-2.5 last:border-0"
                      >
                        <dt className="min-w-0">
                          {f.href ? (
                            <Link href={f.href} className="text-link font-semibold">
                              {f.label}
                            </Link>
                          ) : (
                            <span className="text-muted">{f.label}</span>
                          )}
                        </dt>
                        <dd className="shrink-0 text-right font-bold">{f.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {t.a.notes.map((x) => (
                  <p key={x} className="text-muted mt-2 text-sm">
                    {x}
                  </p>
                ))}
                {(t.a.period || t.a.href) && (
                  <div className="text-muted mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>{t.a.period && `Period: ${t.a.period}`}</span>
                    {t.a.href && (
                      <Link href={t.a.href} className="text-link inline-flex min-h-11 items-center font-semibold">
                        See the records
                      </Link>
                    )}
                  </div>
                )}
              </Card>
            ) : (
              <Card className="text-muted animate-pulse">Checking your records</Card>
            )}
          </div>
        ))}
        <div ref={end} className="scroll-mb-40" />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void go(q);
        }}
        className="sticky bottom-20 mt-5 flex gap-2 rounded-xl border border-[#b9c3d1] bg-white p-2 shadow-[0_6px_24px_rgba(12,28,56,.14)] lg:bottom-6"
      >
        <label className="flex-1">
          <span className="sr-only">Your question</span>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={500}
            placeholder="Ask about your business"
            className="min-h-11 w-full rounded-lg px-3 text-base"
          />
        </label>
        <Button type="submit" size="icon" busy={busy} disabled={!q.trim()} aria-label="Ask">
          {!busy && <SendHorizontal className="size-5" />}
        </Button>
      </form>
    </div>
  );
}
