import { z } from "zod";
import { EXPENSE_CATEGORIES, parseAmount, PAYMENT_METHODS } from "../format";
import { isDate } from "../periods";
import type { RecordKind } from "../types";

// What any reader (AI or the built-in note parser) must return. Unknown values are null, never guesses.
const num = z
  .union([z.number(), z.string()])
  .nullish()
  .transform((v) => {
    const n = parseAmount(v ?? null);
    return n !== null && n >= 0 ? n : null;
  });
const str = z
  .string()
  .nullish()
  .transform((v) => v?.trim().slice(0, 300) || null);
export const extractionSchema = z.object({
  kind: z
    .enum(["sale", "expense", "customer_payment", "debt", "stock_purchase", "other_income", "unknown"])
    .catch("unknown"),
  date: str,
  customer_name: str,
  supplier_name: str,
  items: z
    .array(z.object({ description: str, quantity: num, unit_price: num, line_total: num }))
    .max(100)
    .nullish()
    .transform((v) => v ?? []),
  total: num,
  amount_paid: num,
  outstanding: num,
  amount: num,
  category: str.transform((c) => EXPENSE_CATEGORIES.find((x) => x.toLowerCase() === c?.toLowerCase()) ?? null),
  payment_method: str.transform((c) => PAYMENT_METHODS.find((x) => x.toLowerCase() === c?.toLowerCase()) ?? null),
  notes: str,
  source_text: str,
  confidence: z.coerce
    .number()
    .catch(0)
    .transform((n) => Math.min(1, Math.max(0, n))),
  uncertain_fields: z
    .array(z.string())
    .nullish()
    .transform((v) => v ?? []),
});
export type Extraction = z.infer<typeof extractionSchema>;
export const documentSchema = z.object({
  readable: z.boolean().catch(true),
  transcription: z
    .string()
    .nullish()
    .transform((v) => v ?? ""),
  merchant: str.optional(),
  tax: num.optional(),
  records: z.array(z.unknown()).max(200).catch([]),
});

export type Issue = { field: string; message: string; level: "error" | "check" };
const near = (a: number, b: number) => Math.abs(a - b) < 1;

/** Fills only what arithmetic settles, and lists everything a person must supply or check. No model is trusted for sums. */
export function review(x: Extraction, today: string): { data: Extraction; issues: Issue[] } {
  const d: Extraction = { ...x, items: x.items.map((i) => ({ ...i })) };
  const issues: Issue[] = [];
  const err = (field: string, message: string) => issues.push({ field, message, level: "error" });
  const check = (field: string, message: string) => issues.push({ field, message, level: "check" });
  if (d.kind === "unknown") err("kind", "Choose what kind of record this is.");
  if (!d.date) err("date", "No date was found.");
  else if (!isDate(d.date)) {
    d.date = null;
    err("date", "The date could not be read.");
  } else if (d.date > today) err("date", "This date is in the future. Check the year.");

  if (d.kind === "sale" || d.kind === "stock_purchase") {
    if (!d.items.length) d.items = [{ description: null, quantity: null, unit_price: null, line_total: d.total }];
    if (d.items.length === 1 && d.items[0].line_total === null && d.items[0].unit_price === null && d.total !== null)
      d.items[0].line_total = d.total;
    d.items.forEach((i, n) => {
      const w = d.items.length > 1 ? ` for item ${n + 1}` : "";
      if (!i.description) err(`items.${n}.description`, `No product was found${w}.`);
      if (i.quantity === null || i.quantity === 0) {
        i.quantity = null;
        err(`items.${n}.quantity`, `No quantity was found${w}.`);
      }
      if (
        i.unit_price !== null &&
        i.line_total !== null &&
        i.quantity &&
        !near(i.unit_price * i.quantity, i.line_total)
      )
        check(`items.${n}.unit_price`, `Quantity × price does not equal the total written${w}.`);
      if (i.line_total === null && i.unit_price !== null && i.quantity)
        i.line_total = Math.round(i.unit_price * i.quantity * 100) / 100;
      if (i.unit_price === null && i.line_total !== null && i.quantity)
        i.unit_price = Math.round((i.line_total / i.quantity) * 100) / 100;
      if (i.unit_price === null && i.line_total === null) err(`items.${n}.unit_price`, `No price was found${w}.`);
    });
    const sum = d.items.every((i) => i.line_total !== null)
      ? Math.round(d.items.reduce((a, i) => a + i.line_total!, 0) * 100) / 100
      : null;
    if (d.total !== null && sum !== null && !near(sum, d.total))
      check("total", "The items do not add up to the total written on the page.");
    d.total ??= sum;
    if (
      d.total !== null &&
      d.amount_paid !== null &&
      d.outstanding !== null &&
      !near(d.amount_paid + d.outstanding, d.total)
    )
      check("amount_paid", "Paid and balance do not add up to the total.");
    if (d.total !== null && d.amount_paid === null && d.outstanding !== null && d.outstanding <= d.total)
      d.amount_paid = Math.round((d.total - d.outstanding) * 100) / 100;
    if (d.amount_paid === null) err("amount_paid", "The page does not say how much was paid.");
    else if (d.total !== null) {
      if (d.amount_paid > d.total) err("amount_paid", "Amount paid is more than the total.");
      d.outstanding = Math.max(0, Math.round((d.total - d.amount_paid) * 100) / 100);
      if (d.outstanding > 0 && d.kind === "sale" && !d.customer_name)
        err("customer_name", "Add the customer who owes the balance.");
      if (d.outstanding > 0 && d.kind === "stock_purchase" && !d.supplier_name)
        err("supplier_name", "Add the supplier you owe.");
    }
  } else if (d.kind !== "unknown") {
    d.amount ??= d.total;
    if (!d.amount) err("amount", "No amount was found.");
    if (d.kind === "expense" && !d.category)
      check("category", "Choose a category. It will be saved as Other if you leave it.");
    if ((d.kind === "customer_payment" || d.kind === "debt") && !d.customer_name)
      err("customer_name", "Add the customer's name.");
  }
  for (const f of d.uncertain_fields)
    if (!issues.some((i) => i.field === f)) check(f, "This was hard to read. Compare it with the page.");
  return { data: d, issues };
}
export const needsReview = (x: Extraction, issues: Issue[]) => x.confidence < 0.8 || issues.length > 0;

/** The payload the database posts, from fields a person has reviewed. */
export function toPayload(kind: RecordKind, d: Extraction, productIds: (string | null)[] = []) {
  const common = { date: d.date, payment_method: d.payment_method ?? "Cash", notes: d.notes };
  if (kind === "sale")
    return {
      ...common,
      customer_name: d.customer_name,
      amount_paid: d.amount_paid,
      items: d.items.map((i, n) => ({
        product_id: productIds[n] ?? null,
        description: i.description,
        quantity: i.quantity,
        unit_price: i.unit_price,
        line_total: i.line_total,
      })),
    };
  if (kind === "stock_purchase")
    return {
      ...common,
      supplier_name: d.supplier_name,
      amount_paid: d.amount_paid,
      items: d.items.map((i, n) => ({
        product_id: productIds[n] ?? null,
        description: i.description,
        quantity: i.quantity,
        unit_cost: i.unit_price,
        line_total: i.line_total,
      })),
    };
  if (kind === "expense") return { ...common, category: d.category ?? "Other", description: d.notes, amount: d.amount };
  if (kind === "other_income") return { ...common, description: d.notes, amount: d.amount };
  return { ...common, customer_name: d.customer_name, amount: d.amount };
}
