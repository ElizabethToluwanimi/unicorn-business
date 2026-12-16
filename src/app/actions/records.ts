"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail } from "@/lib/errors";
import { getContext } from "@/lib/session";
import type { Result } from "@/lib/types";

const id = z.uuid(),
  text = (n: number) =>
    z
      .string()
      .trim()
      .max(n)
      .nullish()
      .transform((v) => v || null),
  amount = z.number().finite().min(0).max(1e11),
  day = z.iso.date();
const line = z.object({
  product_id: id.nullish(),
  description: text(300),
  quantity: z.number().finite().positive().max(1e9),
  unit_price: amount.optional(),
  unit_cost: amount.optional(),
  line_total: amount.nullish(),
});
// Shape checks only. Every financial rule is enforced again by the database, which is the authority.
const record = z.object({
  date: day.optional(),
  due_date: day.nullish(),
  customer_id: id.nullish(),
  customer_name: text(120),
  customer_phone: text(30),
  supplier_id: id.nullish(),
  supplier_name: text(120),
  items: z.array(line).max(200).optional(),
  discount: amount.optional(),
  charges: amount.optional(),
  amount: amount.optional(),
  amount_paid: amount.optional(),
  payment_method: text(30),
  category: text(60),
  description: text(300),
  notes: text(1000),
  receipt_document_id: id.nullish(),
  idempotency_key: id.optional(),
  corrects_id: id.nullish(),
  correction_reason: text(500),
  allow_negative: z.boolean().optional(),
  adjust_stock: z.boolean().optional(),
  sale_id: id.nullish(),
  product_id: id.nullish(),
  new_quantity: z.number().finite().min(0).max(1e9).optional(),
  reason: text(300),
});
const refund = z.object({
  sale_id: id,
  date: day.optional(),
  reason: text(300),
  payment_method: text(30),
  idempotency_key: id.optional(),
  items: z.array(z.object({ sale_item_id: id, quantity: z.number().finite().min(0), restock: z.boolean() })).min(1),
});
const KIND = z.enum([
  "sale",
  "expense",
  "customer_payment",
  "debt",
  "stock_purchase",
  "supplier_payment",
  "stock_adjustment",
  "refund",
  "other_income",
  "debt_writeoff",
]);

async function context() {
  const c = await getContext();
  return c?.business ? { ...c, business: c.business } : null;
}
const signedOut: Result<never> = { ok: false, error: "Your session has ended. Sign in again.", code: "SIGNED_OUT" };
const invalid = (e: z.ZodError): Result<never> => ({
  ok: false,
  error: `Check the form: ${e.issues[0]?.path.join(" ").replace(/_/g, " ") || "a value"} is not valid.`,
  code: "INVALID",
});
const refresh = () => revalidatePath("/", "layout");

async function call<T>(fn: string, args: Record<string, unknown>): Promise<Result<T>> {
  const c = await context();
  if (!c) return signedOut;
  const { data, error } = await c.db.rpc(fn, { b: c.business.id, ...args });
  if (error) return fail(error);
  refresh();
  return { ok: true, data: data as T };
}

export async function recordTransaction(
  kind: string,
  payload: unknown,
): Promise<Result<{ id: string; txn_no: string }>> {
  const k = KIND.safeParse(kind);
  if (!k.success) return { ok: false, error: "Unknown record type." };
  const p = (k.data === "refund" ? refund : record).safeParse(payload);
  if (!p.success) return invalid(p.error);
  return call("record_transaction", { kind: k.data, p: p.data });
}
export async function voidTransaction(txn: string, reason: string) {
  return call<null>("void_transaction", { txn, reason });
}
export async function updateTransactionDetails(txn: string, notes: string, due: string | null) {
  return call<null>("update_transaction_details", { txn, new_notes: notes.slice(0, 1000), new_due: due || null });
}

const product = z.object({
  id: id.nullish(),
  name: z.string().trim().min(1, "name").max(120),
  sku: text(60),
  category: text(60),
  supplier_id: id.nullish(),
  supplier_name: text(120),
  description: text(1000),
  is_service: z.boolean(),
  cost_price: amount.nullish(),
  selling_price: amount.nullish(),
  opening_stock: amount.nullish(),
  low_stock_threshold: amount.nullish(),
});
export async function saveProduct(p: unknown) {
  const v = product.safeParse(p);
  return v.success ? call<string>("save_product", { p: v.data }) : invalid(v.error);
}
export async function archiveRecord(entity: "products" | "customers" | "suppliers", rid: string, archive: boolean) {
  return call<null>("archive_record", { entity, rid, archive });
}

const person = z.object({
  name: z.string().trim().min(1).max(120),
  phone: text(30),
  email: z
    .union([z.literal(""), z.email()])
    .nullish()
    .transform((v) => v || null),
  address: text(300),
  notes: text(1000),
  products_supplied: text(500),
});
export async function savePerson(
  kind: "customers" | "suppliers",
  rid: string | null,
  p: unknown,
): Promise<Result<{ id: string }>> {
  const c = await context();
  if (!c) return signedOut;
  if (kind !== "customers" && kind !== "suppliers") return { ok: false, error: "Unknown record type." };
  const v = person.safeParse(p);
  if (!v.success) return invalid(v.error);
  const { name, phone, email, address, notes, products_supplied } = v.data;
  const row =
    kind === "customers" ? { name, phone, email, address, notes } : { name, phone, email, address, products_supplied };
  const { data, error } = rid
    ? await c.db.from(kind).update(row).eq("id", rid).eq("business_id", c.business.id).select("id").single()
    : await c.db
        .from(kind)
        .insert({ ...row, business_id: c.business.id })
        .select("id")
        .single();
  if (error) return fail(error);
  refresh();
  return { ok: true, data };
}

const docItem = z.object({
  product_id: id.nullish(),
  description: z.string().trim().min(1).max(300),
  quantity: z.number().finite().positive().max(1e9),
  unit_price: amount,
});
const doc = z.object({
  id: id.nullish(),
  customer_id: id.nullish(),
  customer_name: text(120),
  customer_contact: text(200),
  issue_date: day,
  expiry_date: day.optional(),
  due_date: day.optional(),
  items: z.array(docItem).min(1).max(100),
  discount: amount,
  charges: amount,
  charges_label: text(60),
  tax_rate: z.number().min(0).max(100),
  notes: text(2000),
  terms: text(3000),
});
export async function saveDocument(kind: "quotation" | "invoice", p: unknown) {
  const v = doc.safeParse(p);
  return v.success
    ? call<string>(kind === "quotation" ? "save_quotation" : "save_invoice", { p: v.data })
    : invalid(v.error);
}
export async function setQuotationStatus(quotation: string, new_status: string) {
  return call<null>("set_quotation_status", { quotation, new_status });
}
export async function duplicateQuotation(quotation: string) {
  return call<string>("duplicate_quotation", { quotation });
}
export async function convertQuotation(quotation: string) {
  return call<string>("convert_quotation", { quotation });
}
export async function issueInvoice(
  invoice: string,
  p: { amount_paid: number; payment_method: string; allow_negative?: boolean },
) {
  return call<string>("issue_invoice", { invoice, p });
}
export async function invoiceFromSale(sale: string) {
  return call<string>("invoice_from_sale", { sale });
}
export async function voidInvoice(invoice: string, reason: string) {
  return call<null>("void_invoice", { invoice, reason });
}

export async function confirmExtraction(
  extraction: string,
  kind: string,
  p: unknown,
  force: boolean,
): Promise<Result<{ id: string; txn_no: string }>> {
  const v = record.safeParse(p);
  return v.success ? call("confirm_extraction", { extraction, kind, p: v.data, force }) : invalid(v.error);
}
export async function rejectExtraction(extraction: string, restore = false) {
  return call<null>("reject_extraction", { extraction, restore });
}

export async function saveGoals(
  month: string,
  goals: { metric: string; target: number | null }[],
): Promise<Result<null>> {
  const c = await context();
  if (!c) return signedOut;
  if (!c.canManage) return { ok: false, error: "Only the owner or a manager can set goals." };
  for (const g of goals) {
    if (g.target !== null && !(g.target > 0 && g.target < 1e11))
      return { ok: false, error: "Enter a target above zero." };
    const q = c.db.from("business_goals");
    const { error } =
      g.target === null
        ? await q.delete().eq("business_id", c.business.id).eq("month", month).eq("metric", g.metric)
        : await q.upsert(
            { business_id: c.business.id, month, metric: g.metric, target: g.target },
            { onConflict: "business_id,month,metric" },
          );
    if (error) return fail(error);
  }
  refresh();
  return { ok: true, data: null };
}
export async function markAlertsRead(rid?: string): Promise<Result<null>> {
  const c = await context();
  if (!c) return signedOut;
  let q = c.db
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("business_id", c.business.id)
    .is("read_at", null);
  if (rid) q = q.eq("id", rid);
  const { error } = await q;
  if (error) return fail(error);
  refresh();
  return { ok: true, data: null };
}
