"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Plus, Trash2 } from "lucide-react";
import { confirmExtraction, rejectExtraction } from "@/app/actions/records";
import { typeRecords } from "@/app/actions/scan";
import { EXPENSE_CATEGORIES, money, PAYMENT_METHODS, symbol } from "@/lib/format";
import { review, toPayload, type Extraction } from "@/lib/scan/extraction";
import type { RecordKind } from "@/lib/types";
import type { PickPerson, PickProduct } from "../record/sale-form";
import { toast } from "../toast";
import { Badge, Card, Notice } from "../ui/basics";
import { Button } from "../ui/button";
import { Combo } from "../ui/combo";
import { AmountField, SelectField, TextArea, TextField } from "../ui/field";
export type Ex = {
  id: string;
  kind: string;
  data: Extraction;
  confidence: number;
  status: "pending" | "confirmed" | "rejected";
  transaction_id: string | null;
};
const KINDS: [string, string][] = [
  ["sale", "Sale"],
  ["expense", "Expense"],
  ["customer_payment", "Customer paid a debt"],
  ["debt", "Customer owes (old debt)"],
  ["stock_purchase", "Stock purchase"],
  ["other_income", "Other income"],
];
const find = (products: PickProduct[], d: string | null) => {
  if (!d) return null;
  const n = (s: string) =>
    s
      .toLowerCase()
      .replace(/(es|s)$/, "")
      .trim();
  return products.find((p) => n(p.name) === n(d))?.id ?? null;
};
type Props = {
  b: { currency: string };
  today: string;
  products: PickProduct[];
  customers: PickPerson[];
  suppliers: PickPerson[];
  adjust: boolean;
};

function Entry({
  x,
  n,
  b,
  today,
  products,
  customers,
  suppliers,
  adjust,
  receipt,
}: Props & { x: Ex; n: number; receipt: boolean }) {
  const router = useRouter(),
    start = useMemo(() => review({ ...x.data, kind: x.kind as Extraction["kind"] }, today), [x, today]);
  const [d, setD] = useState<Extraction>(start.data),
    [ids, setIds] = useState<(string | null)[]>(() => start.data.items.map((i) => find(products, i.description))),
    [busy, setBusy] = useState(""),
    [err, setErr] = useState<{ error: string; code?: string } | null>(null),
    [gone, setGone] = useState(x.status);
  const set = (p: Partial<Extraction>) => setD((v) => ({ ...v, ...p }));
  const now = review({ ...d, uncertain_fields: [], outstanding: null }, today),
    e = (f: string) => now.issues.find((i) => i.field === f && i.level === "error")?.message,
    notes = start.issues.filter((i) => i.level === "check"),
    errors = now.issues.filter((i) => i.level === "error");
  const goods = d.kind === "sale" || d.kind === "stock_purchase",
    total = now.data.total,
    sym = symbol(b.currency),
    conf =
      x.confidence >= 0.8
        ? (["good", "Clear"] as const)
        : x.confidence >= 0.5
          ? (["warn", "Check this"] as const)
          : (["bad", "Hard to read"] as const);
  const item = (i: number, p: Partial<Extraction["items"][0]>) =>
    set({ items: d.items.map((v, j) => (j === i ? { ...v, ...p } : v)), total: null });
  const confirm = async (force = false) => {
    if (errors.length) return setErr({ error: "Fill in the marked boxes first." });
    setBusy("ok");
    setErr(null);
    try {
      const r = await confirmExtraction(
        x.id,
        d.kind,
        { ...toPayload(d.kind as RecordKind, now.data, ids), adjust_stock: adjust, allow_negative: true },
        force,
      );
      if (r.ok) {
        setGone("confirmed");
        toast(`Saved as ${r.data.txn_no ?? "a record"}`);
        router.refresh();
      } else setErr(r);
    } catch {
      setErr({ error: "We could not reach BizMind. Check your connection and try again." });
    }
    setBusy("");
  };
  const reject = async (restore: boolean) => {
    setBusy("no");
    const r = await rejectExtraction(x.id, restore);
    setBusy("");
    if (r.ok) {
      setGone(restore ? "pending" : "rejected");
      router.refresh();
    } else setErr(r);
  };
  const title = KINDS.find(([k]) => k === d.kind)?.[1] ?? "Unknown record";
  if (gone !== "pending")
    return (
      <Card className="flex items-center justify-between gap-3 py-3">
        <p className="min-w-0">
          <span className="font-semibold">{title}</span>
          <span className="text-muted block truncate text-sm">{d.source_text ?? ""}</span>
        </p>
        {gone === "confirmed" ? (
          <Link
            href={x.transaction_id ? `/activity/${x.transaction_id}` : "/activity"}
            className="text-good flex min-h-11 shrink-0 items-center gap-1.5 font-semibold"
          >
            <CheckCircle2 className="size-5" aria-hidden />
            Saved
          </Link>
        ) : (
          <Button size="sm" variant="quiet" busy={busy === "no"} onClick={() => void reject(true)}>
            Rejected. Undo
          </Button>
        )}
      </Card>
    );
  return (
    <Card aria-label={`Record ${n}`} role="group">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-bold">{title}</h3>
          {d.source_text && (
            <p className="text-muted mt-0.5 text-sm whitespace-pre-wrap">Read from: “{d.source_text}”</p>
          )}
        </div>
        <Badge tone={conf[0]}>{conf[1]}</Badge>
      </div>
      {notes.length > 0 && (
        <ul className="bg-warn-soft text-warn mb-4 space-y-1 rounded-lg px-3.5 py-3 text-sm">
          {notes.map((i) => (
            <li key={i.field + i.message} className="flex gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {i.field === "date"
                  ? i.message.startsWith("This was hard")
                    ? "The year was not clear. Check the date."
                    : i.message
                  : i.message}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label={receipt ? "What was this?" : "Kind of record"}
            value={d.kind}
            error={e("kind")}
            onChange={(v) =>
              set({
                kind: v.target.value as Extraction["kind"],
                items:
                  (v.target.value === "sale" || v.target.value === "stock_purchase") && !d.items.length
                    ? [{ description: d.notes, quantity: null, unit_price: null, line_total: d.amount }]
                    : d.items,
                amount: d.amount ?? total,
              })
            }
          >
            {d.kind === "unknown" && <option value="unknown">Choose one</option>}
            {(receipt
              ? [
                  ["expense", "Business expense"],
                  ["stock_purchase", "Stock purchase or supplier invoice"],
                  ...KINDS.filter(([k]) => k !== "expense" && k !== "stock_purchase"),
                ]
              : KINDS
            ).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Date"
            type="date"
            max={today}
            value={d.date ?? ""}
            error={e("date")}
            onChange={(v) => set({ date: v.target.value || null })}
          />
        </div>
        {d.kind !== "expense" &&
          d.kind !== "other_income" &&
          d.kind !== "unknown" &&
          (d.kind === "stock_purchase" ? (
            <Combo
              label="Supplier"
              optional
              value={d.supplier_name ?? ""}
              id={suppliers.find((s) => s.name.toLowerCase() === d.supplier_name?.toLowerCase())?.id ?? null}
              options={suppliers.map((s) => ({ id: s.id, label: s.name }))}
              error={e("supplier_name")}
              onChange={(t) => set({ supplier_name: t || null })}
              createHint="A new supplier will be added."
            />
          ) : (
            <Combo
              label="Customer"
              optional={d.kind === "sale" && !e("customer_name")}
              value={d.customer_name ?? ""}
              id={customers.find((s) => s.name.toLowerCase() === d.customer_name?.trim().toLowerCase())?.id ?? null}
              options={customers.map((s) => ({
                id: s.id,
                label: s.name,
                note: s.outstanding ? money(s.outstanding, b.currency) : undefined,
              }))}
              error={e("customer_name")}
              onChange={(t) => set({ customer_name: t || null })}
              createHint={
                d.kind === "customer_payment"
                  ? "No customer has this exact name. Pick from the list."
                  : "A new customer will be added."
              }
            />
          ))}
        {goods ? (
          <>
            {now.data.items.map((i, j) => (
              <fieldset key={j} className="border-line space-y-3 rounded-lg border p-3">
                <legend className="sr-only">Item {j + 1}</legend>
                <div className="flex items-end gap-2">
                  <Combo
                    className="flex-1"
                    label="Product"
                    value={d.items[j]?.description ?? ""}
                    id={ids[j] ?? null}
                    options={products
                      .filter((p) => d.kind === "sale" || !p.is_service)
                      .map((p) => ({ id: p.id, label: p.name }))}
                    error={e(`items.${j}.description`)}
                    onChange={(t, id) => {
                      item(j, { description: t || null });
                      setIds((a) => {
                        const c = [...a];
                        c[j] = id;
                        return c;
                      });
                    }}
                    createHint={
                      d.kind === "sale"
                        ? "Not linked to your products, so profit will not be counted."
                        : "Will be added to your products."
                    }
                  />
                  {d.items.length > 1 && (
                    <Button
                      variant="quiet"
                      size="icon"
                      aria-label={`Remove item ${j + 1}`}
                      onClick={() => {
                        set({ items: d.items.filter((_, q) => q !== j), total: null });
                        setIds((a) => a.filter((_, q) => q !== j));
                      }}
                    >
                      <Trash2 className="size-5" />
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-[6rem_1fr_1fr]">
                  <AmountField
                    className="max-sm:col-span-2"
                    label="Quantity"
                    prefix={null}
                    value={i.quantity}
                    error={e(`items.${j}.quantity`) && "Needed"}
                    onValue={(q) =>
                      item(j, {
                        quantity: q,
                        ...(q && i.line_total !== null
                          ? { line_total: i.line_total, unit_price: Math.round((i.line_total / q) * 100) / 100 }
                          : {}),
                      })
                    }
                  />
                  <AmountField
                    label="Each"
                    prefix={sym}
                    value={i.unit_price}
                    error={e(`items.${j}.unit_price`) && "Needed"}
                    onValue={(u) =>
                      item(j, {
                        unit_price: u,
                        line_total: u !== null && i.quantity ? Math.round(u * i.quantity * 100) / 100 : null,
                      })
                    }
                  />
                  <AmountField
                    label="Total"
                    prefix={sym}
                    value={i.line_total}
                    onValue={(t) =>
                      item(j, {
                        line_total: t,
                        unit_price: t !== null && i.quantity ? Math.round((t / i.quantity) * 100) / 100 : null,
                      })
                    }
                  />
                </div>
              </fieldset>
            ))}
            <Button
              size="sm"
              variant="quiet"
              onClick={() => {
                set({
                  items: [...d.items, { description: null, quantity: null, unit_price: null, line_total: null }],
                  total: null,
                });
                setIds((a) => [...a, null]);
              }}
            >
              <Plus className="size-4" aria-hidden />
              Add an item
            </Button>
            <div className="grid items-start gap-3 sm:grid-cols-2">
              <AmountField
                label="Amount paid"
                prefix={sym}
                value={d.amount_paid}
                error={e("amount_paid")}
                onValue={(v) => set({ amount_paid: v })}
                hint={
                  total !== null && d.amount_paid !== null && d.amount_paid < total
                    ? `${money(total - d.amount_paid, b.currency)} of ${money(total, b.currency)} still to pay`
                    : total !== null
                      ? `Total is ${money(total, b.currency)}`
                      : undefined
                }
              />
              <SelectField
                label="Paid by"
                value={d.payment_method ?? "Cash"}
                onChange={(v) => set({ payment_method: v.target.value as Extraction["payment_method"] })}
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </SelectField>
            </div>
            {total !== null && d.amount_paid === null && (
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => set({ amount_paid: total })}>
                  Paid in full
                </Button>
                <Button size="sm" variant="outline" onClick={() => set({ amount_paid: 0 })}>
                  Nothing paid yet
                </Button>
              </div>
            )}
          </>
        ) : (
          d.kind !== "unknown" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <AmountField
                label="Amount"
                prefix={sym}
                value={d.amount}
                error={e("amount")}
                onValue={(v) => set({ amount: v, total: null })}
              />
              {d.kind === "expense" && (
                <SelectField
                  label="Category"
                  value={d.category ?? "Other"}
                  onChange={(v) => set({ category: v.target.value as Extraction["category"] })}
                >
                  {EXPENSE_CATEGORIES.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </SelectField>
              )}
              <TextField
                label="Details"
                optional
                value={d.notes ?? ""}
                onChange={(v) => set({ notes: v.target.value || null })}
                maxLength={300}
              />
            </div>
          )
        )}
        {err && (
          <Notice tone={err.code === "DUPLICATE" ? "warn" : "bad"}>
            <p>{err.error}</p>
            {err.code === "DUPLICATE" && (
              <Button
                className="mt-2"
                size="sm"
                variant="outline"
                busy={busy === "ok"}
                onClick={() => void confirm(true)}
              >
                It is a different record. Save it
              </Button>
            )}
          </Notice>
        )}
        <div className="flex gap-2">
          <Button className="flex-1" busy={busy === "ok"} onClick={() => void confirm()}>
            Confirm
          </Button>
          <Button variant="outline" busy={busy === "no"} onClick={() => void reject(false)}>
            Reject
          </Button>
        </div>
      </div>
    </Card>
  );
}
export function Review({
  list,
  receipt,
  adjustDefault,
  ...p
}: Omit<Props, "adjust"> & { list: Ex[]; receipt: boolean; adjustDefault: boolean }) {
  const router = useRouter(),
    [adjust, setAdjust] = useState(adjustDefault),
    [busy, setBusy] = useState(false),
    [seed, setSeed] = useState(0);
  const pending = list.filter((x) => x.status === "pending");
  const clean = pending
    .map((x) => ({ x, r: review({ ...x.data, kind: x.kind as Extraction["kind"] }, p.today) }))
    .filter(({ x, r }) => x.confidence >= 0.8 && !r.issues.length);
  return (
    <div className="space-y-4">
      {pending.length > 0 && (
        <label className="border-line flex items-start gap-3 rounded-lg border bg-white p-3.5">
          <input
            type="checkbox"
            checked={adjust}
            onChange={(e) => setAdjust(e.target.checked)}
            className="accent-navy mt-0.5 size-5"
          />
          <span>
            <span className="font-semibold">Take sold goods out of my current stock</span>
            <span className="text-muted block text-sm">
              Leave this off for old records, if the stock you entered is what you have today.
            </span>
          </span>
        </label>
      )}
      {clean.length > 1 && (
        <Button
          variant="outline"
          busy={busy}
          className="w-full"
          onClick={async () => {
            setBusy(true);
            let ok = 0,
              held = 0;
            for (const { x, r } of clean) {
              const res = await confirmExtraction(
                x.id,
                x.kind,
                {
                  ...toPayload(
                    x.kind as RecordKind,
                    r.data,
                    r.data.items.map((i) => find(p.products, i.description)),
                  ),
                  adjust_stock: adjust,
                  allow_negative: true,
                },
                false,
              );
              if (res.ok) ok++;
              else held++;
            }
            setBusy(false);
            toast(held ? `${ok} saved, ${held} still need you` : `${ok} records saved`);
            setSeed((s) => s + 1);
            router.refresh();
          }}
        >
          Confirm the {clean.length} clear records I have checked
        </Button>
      )}
      {list.map((x, i) => (
        <Entry key={`${x.id}-${x.status}-${seed}`} x={x} n={i + 1} adjust={adjust} receipt={receipt} {...p} />
      ))}
    </div>
  );
}
export function ReadAgain({ id, label = "Try again", aiReady }: { id: string; label?: string; aiReady: boolean }) {
  const router = useRouter(),
    [busy, setBusy] = useState(false);
  if (!aiReady) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      busy={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await fetch(`/api/scan/${id}/process`, { method: "POST" }),
            j = await r.json();
          toast(r.ok ? `${j.found} records found` : j.error);
        } catch {
          toast("The connection dropped. Try again.");
        }
        setBusy(false);
        router.refresh();
      }}
    >
      {label}
    </Button>
  );
}
export function TypeItIn({ id }: { id: string }) {
  const router = useRouter(),
    [t, setT] = useState(""),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState<string | null>(null);
  return (
    <Card>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr(null);
          const r = await typeRecords(id, t);
          setBusy(false);
          if (r.ok) {
            setT("");
            router.refresh();
          } else setErr(r.error);
        }}
      >
        <TextArea
          label="Type what the page says"
          rows={5}
          value={t}
          onChange={(e) => setT(e.target.value)}
          placeholder={"Sept 12\nSarah 2 dresses 60k\npaid 40k\ntransport 3k"}
          hint="One record per line, just as it is written."
        />
        {err && <Notice tone="bad">{err}</Notice>}
        <Button type="submit" busy={busy} variant="outline">
          Turn into records
        </Button>
      </form>
    </Card>
  );
}
