"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { saveDocument } from "@/app/actions/records";
import { money, qty, symbol } from "@/lib/format";
import { addDays } from "@/lib/periods";
import type { BizDoc, DocItem } from "@/lib/types";
import type { PickProduct } from "../record/sale-form";
import { toast } from "../toast";
import { Card, Figures, Notice } from "../ui/basics";
import { Button } from "../ui/button";
import { Combo } from "../ui/combo";
import { AmountField, TextArea, TextField } from "../ui/field";
type Line = {
  key: number;
  product_id: string | null;
  description: string;
  quantity: number | null;
  unit_price: number | null;
};
let k = 0;
const r2 = (n: number) => Math.round(n * 100) / 100;
export function DocForm({
  kind,
  doc,
  items,
  products,
  customers,
  currency,
  today,
  validity = 14,
  terms = "",
}: {
  kind: "quotation" | "invoice";
  doc?: BizDoc & { expiry_date?: string; due_date?: string };
  items?: DocItem[];
  products: PickProduct[];
  customers: { id: string; name: string; phone?: string | null }[];
  currency: string;
  today: string;
  validity?: number;
  terms?: string;
}) {
  const router = useRouter(),
    quote = kind === "quotation",
    end0 = doc?.expiry_date ?? doc?.due_date ?? addDays(today, quote ? validity : 7),
    sym = symbol(currency);
  const [who, setWho] = useState({ text: doc?.customer_name ?? "", id: doc?.customer_id ?? (null as string | null) }),
    [contact, setContact] = useState(doc?.customer_contact ?? ""),
    [issue, setIssue] = useState(doc?.issue_date ?? today),
    [end, setEnd] = useState(end0),
    [lines, setLines] = useState<Line[]>(() =>
      items?.length
        ? items.map((i) => ({
            key: ++k,
            product_id: i.product_id,
            description: i.description,
            quantity: i.quantity,
            unit_price: i.unit_price,
          }))
        : [{ key: ++k, product_id: null, description: "", quantity: 1, unit_price: null }],
    ),
    [discount, setDiscount] = useState<number | null>(doc?.discount || null),
    [charges, setCharges] = useState<number | null>(doc?.charges || null),
    [chargeLabel, setLabel] = useState(doc?.charges_label ?? ""),
    [rate, setRate] = useState<number | null>(doc?.tax_rate || null),
    [notes, setNotes] = useState(doc?.notes ?? ""),
    [tc, setTc] = useState(doc ? (doc.terms ?? "") : terms),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState<string | null>(null),
    [tried, setTried] = useState(false);
  const set = (key: number, p: Partial<Line>) => setLines((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const sub = r2(lines.reduce((a, l) => a + r2((l.quantity ?? 0) * (l.unit_price ?? 0)), 0)),
    base = sub - (discount ?? 0) + (charges ?? 0),
    tax = r2((base * (rate ?? 0)) / 100),
    total = r2(base + tax);
  const save = async () => {
    setTried(true);
    if (
      !who.text.trim() ||
      lines.some((l) => !l.description.trim() || !l.quantity || l.unit_price === null) ||
      (discount ?? 0) > sub ||
      end < issue
    )
      return setErr("Fill in the marked boxes first.");
    setBusy(true);
    setErr(null);
    try {
      const r = await saveDocument(kind, {
        id: doc?.id,
        customer_id: who.id,
        customer_name: who.text,
        customer_contact: contact,
        issue_date: issue,
        ...(quote ? { expiry_date: end } : { due_date: end }),
        items: lines.map(({ product_id, description, quantity, unit_price }) => ({
          product_id,
          description,
          quantity,
          unit_price,
        })),
        discount: discount ?? 0,
        charges: charges ?? 0,
        charges_label: chargeLabel,
        tax_rate: rate ?? 0,
        notes,
        terms: tc,
      });
      if (r.ok) {
        toast(quote ? "Quotation saved" : "Invoice draft saved");
        router.push(`/${kind}s/${r.data}`);
      } else {
        setErr(r.error);
        setBusy(false);
      }
    } catch {
      setErr("We could not reach BizMind. Check your connection and tap Save again.");
      setBusy(false);
    }
  };
  return (
    <form
      noValidate
      className="grid items-start gap-5 lg:grid-cols-[1fr_20rem]"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="space-y-5">
        <Card className="grid gap-4 sm:grid-cols-2">
          <Combo
            label="Customer"
            value={who.text}
            id={who.id}
            options={customers.map((c) => ({ id: c.id, label: c.name, note: c.phone ?? undefined }))}
            error={tried && !who.text.trim() ? "Enter the customer's name." : null}
            onChange={(text, id) => {
              setWho({ text, id });
              const p = customers.find((c) => c.id === id)?.phone;
              if (p && !contact) setContact(p);
            }}
          />
          <TextField
            label="Phone, email or address"
            optional
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            maxLength={200}
          />
          <TextField
            label="Date"
            type="date"
            value={issue}
            max={quote ? undefined : today}
            onChange={(e) => setIssue(e.target.value)}
          />
          <TextField
            label={quote ? "Valid until" : "Payment due"}
            type="date"
            value={end}
            min={issue}
            onChange={(e) => setEnd(e.target.value)}
            error={end < issue ? "This is before the document date." : null}
          />
        </Card>
        <Card className="space-y-5">
          <h2 className="font-bold">Items</h2>
          {lines.map((l, i) => (
            <fieldset key={l.key} className="border-line space-y-3 border-b pb-5">
              <legend className="sr-only">Item {i + 1}</legend>
              <div className="flex items-end gap-2">
                <Combo
                  className="flex-1"
                  label="Product or service"
                  value={l.description}
                  id={l.product_id}
                  options={products.map((p) => ({
                    id: p.id,
                    label: p.name,
                    note: p.selling_price !== null ? money(p.selling_price, currency) : undefined,
                  }))}
                  error={tried && !l.description.trim() ? "Describe this item." : null}
                  onChange={(description, id) => {
                    const p = products.find((x) => x.id === id);
                    set(l.key, {
                      description,
                      product_id:
                        id ??
                        (l.product_id &&
                        description
                          .toLowerCase()
                          .includes(products.find((x) => x.id === l.product_id)?.name.toLowerCase() ?? "\0")
                          ? l.product_id
                          : null),
                      ...(p && id !== l.product_id ? { unit_price: p.selling_price ?? l.unit_price } : {}),
                    });
                  }}
                  hint={l.product_id ? "Linked to your product. You can add details after the name." : undefined}
                />
                {lines.length > 1 && (
                  <Button
                    variant="quiet"
                    size="icon"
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
                  label="Unit price"
                  prefix={sym}
                  value={l.unit_price}
                  onValue={(unit_price) => set(l.key, { unit_price })}
                  error={tried && l.unit_price === null ? "Enter a price." : null}
                  hint={
                    (l.quantity ?? 0) > 1 && l.unit_price
                      ? `${qty(l.quantity)} × ${money(l.unit_price, currency)} = ${money(l.quantity! * l.unit_price, currency)}`
                      : undefined
                  }
                />
              </div>
            </fieldset>
          ))}
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setLines((l) => [...l, { key: ++k, product_id: null, description: "", quantity: 1, unit_price: null }])
            }
          >
            <Plus className="size-4" aria-hidden />
            Add another item
          </Button>
        </Card>
        <Card className="grid gap-4 sm:grid-cols-2">
          <AmountField
            label="Discount"
            optional
            prefix={sym}
            value={discount}
            onValue={setDiscount}
            error={(discount ?? 0) > sub ? "More than the subtotal." : null}
          />
          <AmountField
            label="Tax rate, %"
            optional
            prefix={null}
            value={rate}
            onValue={setRate}
            hint="Only if you charge VAT."
          />
          <AmountField label="Additional charge" optional prefix={sym} value={charges} onValue={setCharges} />
          {!!charges && (
            <TextField
              label="What is the charge for?"
              value={chargeLabel}
              placeholder="Delivery"
              onChange={(e) => setLabel(e.target.value)}
              maxLength={60}
            />
          )}
          <TextArea
            className="sm:col-span-2"
            label="Notes"
            optional
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={2000}
          />
          <TextArea
            className="sm:col-span-2"
            label="Terms and conditions"
            optional
            rows={3}
            value={tc}
            onChange={(e) => setTc(e.target.value)}
            maxLength={3000}
          />
        </Card>
      </div>
      <Card className="space-y-4 lg:sticky lg:top-8">
        <Figures
          currency={currency}
          rows={[
            { label: "Subtotal", value: sub },
            discount ? { label: "Discount", value: -discount } : null,
            charges ? { label: chargeLabel || "Additional charge", value: charges } : null,
            tax ? { label: `Tax (${rate}%)`, value: tax } : null,
            { label: "Total", value: total, strong: true },
          ]}
        />
        <p className="text-muted text-sm">
          {quote
            ? "A quotation is not a sale. Nothing is added to your records."
            : "This saves a draft. The sale is recorded when you issue the invoice."}
        </p>
        {err && <Notice tone="bad">{err}</Notice>}
        <Button type="submit" busy={busy} className="w-full">
          {quote ? "Save quotation" : "Save draft"}
        </Button>
      </Card>
    </form>
  );
}
