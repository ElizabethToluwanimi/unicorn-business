"use client";
import { useState } from "react";
import { EXPENSE_CATEGORIES, money, PAYMENT_METHODS, qty, symbol } from "@/lib/format";
import { Card, Notice } from "../ui/basics";
import { Button } from "../ui/button";
import { Combo } from "../ui/combo";
import { AmountField, SelectField, TextField } from "../ui/field";
import { SaveError, useRecord } from "./use-record";
import type { PickPerson, PickProduct } from "./sale-form";
import { AttachReceipt } from "./attach-receipt";

type Kind = "expense" | "customer_payment" | "debt" | "other_income" | "supplier_payment";
const TEXT: Record<Kind, { amount: string; save: string; done: string }> = {
  expense: { amount: "How much did you spend?", save: "Save expense", done: "Expense saved" },
  customer_payment: { amount: "How much did they pay?", save: "Save payment", done: "Payment saved" },
  debt: { amount: "How much do they owe?", save: "Save old debt", done: "Old debt saved" },
  other_income: { amount: "How much did you receive?", save: "Save income", done: "Income saved" },
  supplier_payment: { amount: "How much did you pay?", save: "Save payment", done: "Payment saved" },
};
export type MoneyStart = {
  date?: string;
  amount?: number;
  category?: string;
  description?: string;
  method?: string;
  notes?: string;
  corrects_id?: string;
  person?: PickPerson | null;
  sale_id?: string;
  sale_label?: string;
};
export function MoneyForm({
  kind,
  people = [],
  today,
  currency,
  start,
  back,
}: {
  kind: Kind;
  people?: PickPerson[];
  today: string;
  currency: string;
  start?: MoneyStart;
  back?: string;
}) {
  const [amount, setAmount] = useState<number | null>(start?.amount ?? null),
    [date, setDate] = useState(start?.date ?? today),
    [category, setCategory] = useState(start?.category ?? ""),
    [description, setDescription] = useState(start?.description ?? ""),
    [method, setMethod] = useState(start?.method ?? "Cash"),
    [notes, setNotes] = useState(start?.notes ?? ""),
    [person, setPerson] = useState({
      text: start?.person?.name ?? "",
      id: start?.person?.id ?? (null as string | null),
    }),
    [due, setDue] = useState(""),
    [receipt, setReceipt] = useState<string | null>(null),
    [why, setWhy] = useState(""),
    [tried, setTried] = useState(false);
  const { save, busy, error } = useRecord(kind, { message: TEXT[kind].done, to: back });
  const needs = kind === "customer_payment" || kind === "debt" || kind === "supplier_payment",
    sup = kind === "supplier_payment";
  const who = people.find((p) => p.id === person.id),
    owed = who?.outstanding;
  const paying = kind === "customer_payment" || sup;
  const personError =
    tried && needs && (kind === "debt" ? !person.text.trim() : !person.id)
      ? sup
        ? "Choose a supplier."
        : kind === "debt"
          ? "Enter the customer's name."
          : "Choose a customer who owes you."
      : null;
  const submit = () => {
    setTried(true);
    if (
      !amount ||
      (needs && (kind === "debt" ? !person.text.trim() : !person.id)) ||
      (kind === "expense" && !category) ||
      (start?.corrects_id && !why.trim())
    )
      return;
    void save({
      amount,
      date,
      payment_method: method,
      notes,
      corrects_id: start?.corrects_id,
      correction_reason: why,
      ...(kind === "expense" ? { category, description, receipt_document_id: receipt } : {}),
      ...(kind === "other_income" || kind === "debt" ? { description } : {}),
      ...(kind === "debt" ? { due_date: due || null } : {}),
      ...(sup ? { supplier_id: person.id } : needs ? { customer_id: person.id, customer_name: person.text } : {}),
      ...(start?.sale_id ? { sale_id: start.sale_id } : {}),
    });
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      noValidate
      className="max-w-xl"
    >
      <Card className="space-y-4">
        {needs &&
          (start?.sale_id ? (
            <Notice>{start.sale_label}</Notice>
          ) : (
            <Combo
              label={sup ? "Supplier" : "Customer"}
              value={person.text}
              id={person.id}
              options={people.map((p) => ({
                id: p.id,
                label: p.name,
                note: p.outstanding ? money(p.outstanding, currency) : undefined,
              }))}
              onChange={(text, id) => setPerson({ text, id })}
              error={personError}
              createHint={kind === "debt" ? "A new customer will be added." : "Pick a name from the list."}
              hint={
                paying && owed !== undefined ? `${sup ? "You owe" : "Owes you"} ${money(owed, currency)}` : undefined
              }
            />
          ))}
        <AmountField
          label={TEXT[kind].amount}
          prefix={symbol(currency)}
          value={amount}
          onValue={setAmount}
          error={
            tried && !amount
              ? "Enter an amount above zero."
              : paying && owed !== undefined && (amount ?? 0) > owed
                ? `More than the ${money(owed, currency)} owed.`
                : null
          }
        />
        {paying && !!owed && amount !== owed && (
          <Button size="sm" variant="outline" onClick={() => setAmount(owed)}>
            Full balance, {money(owed, currency)}
          </Button>
        )}
        {kind === "expense" && (
          <>
            <SelectField
              label="What was it for?"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              error={tried && !category ? "Choose a category." : null}
            >
              <option value="" disabled>
                Choose one
              </option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </SelectField>
            <TextField
              label="Details"
              optional
              placeholder="For example: bus to Balogun market"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={300}
            />
          </>
        )}
        {kind === "other_income" && (
          <TextField
            label="What was it for?"
            placeholder="For example: sold an old shelf"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={300}
            hint="Use this for money that is not from selling your goods or services."
          />
        )}
        {kind === "debt" && (
          <TextField
            label="What was it for?"
            optional
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={300}
            hint="Use this for debts from before you started using BizMind. They are not counted as new sales."
          />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={kind === "debt" ? "Date of the debt" : "Date"}
            type="date"
            value={date}
            max={today}
            onChange={(e) => setDate(e.target.value)}
          />
          {kind === "debt" ? (
            <TextField
              label="When will they pay?"
              optional
              type="date"
              value={due}
              min={date}
              onChange={(e) => setDue(e.target.value)}
            />
          ) : (
            <SelectField label="Paid by" value={method} onChange={(e) => setMethod(e.target.value)}>
              {PAYMENT_METHODS.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </SelectField>
          )}
        </div>
        {kind === "expense" && <AttachReceipt value={receipt} onValue={setReceipt} />}
        <TextField label="Note" optional value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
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
        <SaveError error={error} />
        <Button type="submit" busy={busy} className="w-full">
          {start?.corrects_id ? "Save correction" : TEXT[kind].save}
        </Button>
      </Card>
    </form>
  );
}
export function AdjustForm({ products, start, today }: { products: PickProduct[]; start?: string; today: string }) {
  const first = products.find((p) => p.id === start);
  const [pick, setPick] = useState({ text: first?.name ?? "", id: first?.id ?? (null as string | null) }),
    [count, setCount] = useState<number | null>(null),
    [reason, setReason] = useState(""),
    [other, setOther] = useState(""),
    [tried, setTried] = useState(false);
  const p = products.find((x) => x.id === pick.id);
  const why = reason === "Other" ? other : reason;
  const { save, busy, error } = useRecord("stock_adjustment", {
    message: "Stock corrected",
    to: pick.id ? `/inventory/${pick.id}` : "/inventory",
  });
  return (
    <form
      noValidate
      className="max-w-xl"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (p && count !== null && why.trim())
          void save({ product_id: p.id, new_quantity: count, reason: why, date: today });
      }}
    >
      <Card className="space-y-4">
        <Combo
          label="Product"
          value={pick.text}
          id={pick.id}
          options={products.map((x) => ({ id: x.id, label: x.name, note: `${qty(x.stock_qty)} in stock` }))}
          onChange={(text, id) => setPick({ text, id })}
          error={tried && !p ? "Choose a product from the list." : null}
        />
        <AmountField
          label="How many do you actually have?"
          prefix={null}
          value={count}
          onValue={setCount}
          error={tried && count === null ? "Count the stock and enter the number." : null}
          hint={
            p
              ? `BizMind shows ${qty(p.stock_qty)}.${count !== null && count !== p.stock_qty ? ` This will ${count > p.stock_qty ? "add" : "remove"} ${qty(Math.abs(count - p.stock_qty))}.` : ""}`
              : undefined
          }
        />
        <SelectField
          label="Why is it different?"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={tried && !reason ? "Choose a reason." : null}
        >
          <option value="" disabled>
            Choose one
          </option>
          {[
            "Counted the stock again",
            "Damaged or expired",
            "Lost or stolen",
            "Used in the business",
            "Given away",
            "Other",
          ].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </SelectField>
        {reason === "Other" && (
          <TextField
            label="Reason"
            value={other}
            onChange={(e) => setOther(e.target.value)}
            error={tried && !other.trim() ? "Write a short reason." : null}
            maxLength={300}
          />
        )}
        <SaveError error={error} />
        <Button type="submit" busy={busy} className="w-full">
          Save new count
        </Button>
      </Card>
    </form>
  );
}
export function RefundForm({
  saleId,
  items,
  outstanding,
  currency,
  today,
  back,
}: {
  saleId: string;
  items: {
    id: string;
    description: string;
    quantity: number;
    returned_qty: number;
    net_amount: number;
    tax_amount: number;
    product_id: string | null;
  }[];
  outstanding: number;
  currency: string;
  today: string;
  back: string;
}) {
  const [rows, setRows] = useState(() =>
      items.map((i) => ({ ...i, back: 0 as number | null, restock: !!i.product_id })),
    ),
    [reason, setReason] = useState(""),
    [date, setDate] = useState(today),
    [method, setMethod] = useState("Cash"),
    [tried, setTried] = useState(false);
  const { save, busy, error } = useRecord("refund", { message: "Refund saved", to: back });
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const part = (v: number, i: (typeof rows)[0]) =>
    r2((v * (i.returned_qty + (i.back ?? 0))) / i.quantity) - r2((v * i.returned_qty) / i.quantity);
  const total = r2(rows.reduce((a, i) => a + part(i.net_amount, i) + part(i.tax_amount, i), 0)),
    off = Math.min(total, outstanding),
    cash = r2(total - off);
  return (
    <form
      noValidate
      className="max-w-xl"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (total >= 0 && rows.some((x) => (x.back ?? 0) > 0) && reason.trim())
          void save({
            sale_id: saleId,
            reason,
            date,
            payment_method: method,
            items: rows
              .filter((x) => (x.back ?? 0) > 0)
              .map((x) => ({ sale_item_id: x.id, quantity: x.back, restock: x.restock })),
          });
      }}
    >
      <Card className="space-y-5">
        {rows.map((x, n) => {
          const max = x.quantity - x.returned_qty;
          return (
            <fieldset key={x.id} className="border-line space-y-2 border-b pb-4">
              <legend className="font-bold">{x.description}</legend>
              <AmountField
                label={`How many came back? (up to ${qty(max)})`}
                prefix={null}
                value={x.back}
                disabled={max <= 0}
                onValue={(v) => setRows((a) => a.map((y, i) => (i === n ? { ...y, back: v } : y)))}
                error={(x.back ?? 0) > max ? `Only ${qty(max)} can be returned.` : null}
              />
              {x.product_id && (
                <label className="flex min-h-11 items-center gap-3">
                  <input
                    type="checkbox"
                    className="accent-navy size-5"
                    checked={x.restock}
                    onChange={(e) =>
                      setRows((a) => a.map((y, i) => (i === n ? { ...y, restock: e.target.checked } : y)))
                    }
                  />
                  Good enough to sell again (put back in stock)
                </label>
              )}
            </fieldset>
          );
        })}
        <TextField
          label="Why was it returned?"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={tried && !reason.trim() ? "Write a short reason." : null}
          maxLength={300}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
          {cash > 0 && (
            <SelectField label="Money returned by" value={method} onChange={(e) => setMethod(e.target.value)}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </SelectField>
          )}
        </div>
        {total > 0 ? (
          <Notice tone="navy">
            Refund of {money(total, currency)}.{off > 0 && ` ${money(off, currency)} comes off what the customer owes.`}
            {cash > 0 && ` ${money(cash, currency)} goes back to the customer.`}
          </Notice>
        ) : (
          tried && <Notice tone="bad">Enter how many items came back.</Notice>
        )}
        <SaveError error={error} />
        <Button type="submit" busy={busy} className="w-full">
          Save refund
        </Button>
      </Card>
    </form>
  );
}
