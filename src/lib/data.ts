import "server-only";
import { must, type BusinessContext } from "./session";
import type { Customer, Product, Supplier } from "./types";
import type { PickPerson, PickProduct } from "@/components/record/sale-form";
export async function pickLists(
  c: BusinessContext,
): Promise<{ products: PickProduct[]; customers: PickPerson[]; suppliers: PickPerson[] }> {
  const [p, k, s] = await Promise.all([
    c.db
      .from("product_list")
      .select("id,name,selling_price,cost_price,stock_qty,is_service")
      .eq("business_id", c.business.id)
      .is("archived_at", null)
      .order("name")
      .limit(1000),
    c.db
      .from("customer_balances")
      .select("id,name,outstanding")
      .eq("business_id", c.business.id)
      .is("archived_at", null)
      .order("name")
      .limit(1000),
    c.db
      .from("supplier_balances")
      .select("id,name,outstanding")
      .eq("business_id", c.business.id)
      .is("archived_at", null)
      .order("name")
      .limit(1000),
  ]);
  return { products: must(p) as Product[], customers: must(k) as Customer[], suppliers: must(s) as Supplier[] };
}
export const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
export type Query = Promise<Record<string, string | string[] | undefined>>;
/** Every row, in pages, so the API's 1,000-row limit never hides records from a total or a list. */
export async function all<T>(
  get: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  cap = 10000,
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < cap; i += 1000) {
    const r = must(await get(i, i + 999)) as T[];
    out.push(...r);
    if (r.length < 1000) break;
  }
  return out;
}
