"use client";
import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { money, PAYMENT_METHODS, qty, symbol } from "@/lib/format";
import { Card, Figures } from "../ui/basics";
import { Button } from "../ui/button";
import { Combo } from "../ui/combo";
import { AmountField, SelectField, TextArea, TextField } from "../ui/field";
import { SaveError, useRecord } from "./use-record";

export type PickProduct = {
  id: string;
  name: string;
  selling_price: number | null;
  cost_price: number | null;
  stock_qty: number;
  is_service: boolean;
};
export type PickPerson = { id: string; name: string; outstanding?: number };
type Line = { key: number; text: string; product_id: string | null; quantity: number | null; price: number | null };
export type SaleStart = {
  date: string;
  due_date: string | null;
  customer: PickPerson | null;
  items: { product_id: string | null; description: string; quantity: number; price: number }[];
  discount: number;
  charges: number;
  amount_paid: number;
  method: string;
  notes: string;
  corrects_id?: string;
};
let n = 0;
const blank = (): Line => ({ key: ++n, text: "", product_id: null, quantity: 1, price: null });

/** One form for sales and stock purchases: the same steps, with the money going the other way. */
export function SaleForm({
  mode,
  products,
  people,
  today,
  currency,
  start,
  credit,
}: {
  mode: "sale" | "stock_purchase";
  products: PickProduct[];
  people: PickPerson[];
  today: string;
  currency: string;
  start?: SaleStart;
  credit?: boolean;
}) {
  const buying = mode === "stock_purchase",
    m = (v: number) => money(v, currency),
    sym = symbol(currency);
  const [date, setDate] = useState(start?.date ?? today),
    [due, setDue] = useState(start?.due_date ?? ""),
    [person, setPerson] = useState({
      text: start?.customer?.name ?? "",
      id: start?.customer?.id ?? (null as string | null),
    });
  const [lines, setLines] = useState<Line[]>(() =>
    start?.items.length
      ? start.items.map((i) => ({
          key: ++n,
          text: i.description,
          product_id: i.product_id,
          quantity: i.quantity,
          price: i.price,
        }))
      : [blank()],
  );
  const [discount, setDiscount] = useState<number | null>(start?.discount || null),
    [charges, setCharges] = useState<number | null>(start?.charges || null),
    [paid, setPaid] = useState<number | null>(start?.corrects_id ? start.amount_paid : credit ? 0 : null),
    [touched, setTouched] = useState(!!start?.corrects_id || !!credit),
    [method, setMethod] = useState(start?.method ?? "Cash"),
    [notes, setNotes] = useState(start?.notes ?? ""),
    [why, setWhy] = useState(""),
    [more, setMore] = useState(!!(start?.discount || start?.charges || start?.notes)),
    [tried, setTried] = useState(false);
  const { save, busy, error } = useRecord(mode, {
    message: start?.corrects_id ? "Correction saved" : buying ? "Stock purchase saved" : "Sale saved",
  });
  const set = (key: number, p: Partial<Line>) => setLines((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const opts = useMemo(
    () =>
      products
        .filter((p) => !buying || !p.is_service)
        .map((p) => ({ id: p.id, label: p.name, note: p.is_service ? "Service" : `${qty(p.stock_qty)} in stock` })),
    [products, buying],
  );
  const sub = lines.reduce((a, l) => a + Math.round((l.quantity ?? 0) * (l.price ?? 0) * 100) / 100, 0),
    total = Math.round((sub - (discount ?? 0) + (charges ?? 0)) * 100) / 100;
  const paying = touched ? (paid ?? 0) : total,
    left = Math.round((total - paying) * 100) / 100;
  const lineError = (l: Line) =>
    !tried ? null : !l.text.trim() ? (buying ? "Choose what you bought." : "Choose what you sold.") : null;
  const submit = (force = false) => {
    setTried(true);
    if (
      lines.some((l) => !l.text.trim() || !l.quantity || l.price === null) ||
      paying > total ||
      (left > 0 && !person.text.trim()) ||
      (start?.corrects_id && !why.trim())
    ) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    void save({
      date,
      due_date: left > 0 && due ? due : null,
      [buying ? "supplier_id" : "customer_id"]: person.id,
      [buying ? "supplier_name" : "customer_name"]: person.text,
      discount: discount ?? 0,
      charges: charges ?? 0,
      amount_paid: paying,
      payment_method: method,
      notes,
      allow_negative: force,
      corrects_id: start?.corrects_id,
      correction_reason: why,
      items: lines.map((l) => ({
        product_id: l.product_id,
        description: l.text,
        quantity: l.quantity,
        ...(buying ? { unit_cost: l.price } : { unit_price: l.price }),
      })),
    });
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      noValidate
      className="grid items-start gap-5 lg:grid-cols-[1fr_20rem]"
    >
      <div className="space-y-5">
        <Card className="space-y-5">
          {lines.map((l, i) => {
            const p = products.find((x) => x.id === l.product_id);
            return (
              <fieldset key={l.key} className="border-line space-y-3 border-b pb-5 last:border-0 last:pb-0">
                <legend className="sr-only">Item {i + 1}</legend>
                <div className="flex items-end gap-2">
                  <Combo
                    className="flex-1"
                    label={buying ? "What did you buy?" : "What did you sell?"}
                    value={l.text}
                    id={l.product_id}
                    options={opts}
                    error={lineError(l)}
                    createHint={
                      buying
                        ? "This is new. It will be added to your products."
                        : "Not in your products, so stock and profit will not be tracked."
                    }
                    onChange={(text, pid) => {
                      const x = products.find((y) => y.id === pid);
                      set(l.key, {
                        text,
                        product_id: pid,
                        ...(x && pid !== l.product_id
                          ? { price: (buying ? x.cost_price : x.selling_price) ?? l.price }
                          : {}),
                      });
                    }}
                  />
                  {lines.length > 1 && (
                    <Button
                      variant="quiet"
                      size="icon"
                      className="mb-0.5"
                      aria-label={`Remove item ${i + 1}`}
                      onClick={() => setLines((x) => x.filter((y) => y.key !== l.key))}
                    >
                      <Trash2 className="size-5" />
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-[6.5rem_1fr] gap-3">
                  <AmountField
                    label="Quantity"
                    prefix={null}
                    value={l.quantity}
                    onValue={(quantity) => set(l.key, { quantity })}
                    error={tried && !l.quantity ? "Needed" : null}
                  />
                  <AmountField
                    label={buying ? "Cost of each" : "Price of each"}
                    prefix={sym}
                    value={l.price}
                    onValue={(price) => set(l.key, { price })}
                    error={tried && l.price === null ? "Enter a price." : null}
                    hint={
                      (l.quantity ?? 0) > 1 && l.price
                        ? `${qty(l.quantity)} × ${m(l.price)} = ${m(l.quantity! * l.price)}`
                        : undefined
                    }
                  />
                </div>
                {!buying && p && !p.is_service && (l.quantity ?? 0) > p.stock_qty && (
                  <p className="text-warn text-sm">You have {qty(Math.max(0, p.stock_qty))} in stock.</p>
                )}
              </fieldset>
            );
          })}
          <Button variant="outline" size="sm" onClick={() => setLines((l) => [...l, blank()])}>
            <Plus className="size-4" aria-hidden />
            Add another item
          </Button>
        </Card>
        <Card className="grid gap-4 sm:grid-cols-2">
          <Combo
            label={buying ? "Supplier" : "Customer"}
            optional={left <= 0}
            value={person.text}
            id={person.id}
            options={people.map((p) => ({
              id: p.id,
              label: p.name,
              note: p.outstanding ? `${buying ? "You owe" : "Owes"} ${m(p.outstanding)}` : undefined,
            }))}
            error={
              tried && left > 0 && !person.text.trim()
                ? buying
                  ? "Add the supplier you owe."
                  : "Add the customer who owes the balance."
                : null
            }
            createHint={`A new ${buying ? "supplier" : "customer"} will be added.`}
            onChange={(text, id) => setPerson({ text, id })}
          />
          <TextField
            label="Date"
            type="date"
            value={date}
            max={today}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </Card>
        {!buying && !more ? (
          <Button variant="quiet" size="sm" onClick={() => setMore(true)}>
            Add a discount, delivery charge or note
          </Button>
        ) : (
          <Card className="grid gap-4 sm:grid-cols-2">
            {!buying && (
              <>
                <AmountField
                  label="Discount"
                  optional
                  prefix={sym}
                  value={discount}
                  onValue={setDiscount}
                  error={(discount ?? 0) > sub ? "More than the sale." : null}
                />
                <AmountField
                  label="Delivery or other charge"
                  optional
                  prefix={sym}
                  value={charges}
                  onValue={setCharges}
                />
              </>
            )}
            <TextArea
              className="sm:col-span-2"
              label="Note"
              optional
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1000}
            />
          </Card>
        )}
      </div>
      <Card className="space-y-4 lg:sticky lg:top-8">
        <Figures
          currency={currency}
          rows={[
            (!!discount || !!charges) && { label: "Subtotal", value: sub },
            discount ? { label: "Discount", value: -discount } : null,
            charges ? { label: "Charges", value: charges } : null,
            { label: "Total", value: total, strong: true },
          ]}
        />
        <AmountField
          label={buying ? "How much did you pay?" : "How much was paid?"}
          prefix={sym}
          value={touched ? paid : total || null}
          onValue={(v) => {
            setTouched(true);
            setPaid(v);
          }}
          error={paying > total ? "More than the total." : null}
          hint={touched && left > 0 ? `${m(left)} left to pay` : "Change this if only part was paid."}
        />
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            className="flex-1"
            onClick={() => {
              setTouched(false);
              setPaid(null);
            }}
          >
            Paid in full
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="flex-1"
            onClick={() => {
              setTouched(true);
              setPaid(0);
            }}
          >
            Nothing yet
          </Button>
        </div>
        {paying > 0 && (
          <SelectField label="Paid by" value={method} onChange={(e) => setMethod(e.target.value)}>
            {PAYMENT_METHODS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </SelectField>
        )}
        {left > 0 && !buying && (
          <TextField
            label="When will they pay?"
            optional
            type="date"
            min={date}
            value={due}
            onChange={(e) => setDue(e.target.value)}
            hint="BizMind will tell you when it is late."
          />
        )}
        {start?.corrects_id && (
          <TextField
            label="What was wrong?"
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            error={tried && !why.trim() ? "Write a short reason." : null}
            hint="Kept in the history with the original record."
            maxLength={300}
          />
        )}
        <SaveError error={error} busy={busy} onForce={() => submit(true)} />
        <Button type="submit" busy={busy} className="w-full">
          {start?.corrects_id ? "Save correction" : buying ? "Save purchase" : "Save sale"}
        </Button>
      </Card>
    </form>
  );
}
