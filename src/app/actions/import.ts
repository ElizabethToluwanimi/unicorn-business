"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail } from "@/lib/errors";
import { getContext } from "@/lib/session";
import { FIELDS, mapRows, type Mapping } from "@/lib/sheets/import";
import type { Result } from "@/lib/types";
const input = z.object({
  name: z.string().max(255),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  headers: z.array(z.string().max(500)).max(60),
  rows: z.array(z.array(z.string().max(2000)).max(60)).max(2000),
  kind: z.enum(["sale", "expense", "customer_payment", "debt", "product", "mixed"]),
  mapping: z.record(z.string(), z.number().int().min(0).max(59)),
  dateOrder: z.enum(["dmy", "mdy"]),
  assumePaid: z.boolean(),
  adjustStock: z.boolean(),
});
/** Maps and checks the rows again here: the browser's preview is never trusted. */
export async function commitImport(
  p: unknown,
): Promise<Result<{ batch_id: string; imported: number; duplicates: number; failed: number }>> {
  const c = await getContext();
  if (!c?.business) return { ok: false, error: "Your session has ended. Sign in again." };
  const v = input.safeParse(p);
  if (!v.success)
    return { ok: false, error: "This file has a value that is too long or a column that could not be read." };
  const { name, sha256, headers, rows, adjustStock, mapping, ...o } = v.data;
  const map = Object.fromEntries(Object.entries(mapping).filter(([k]) => k in FIELDS)) as Mapping;
  const { data, error } = await c.db.rpc("commit_import", {
    b: c.business.id,
    p: {
      file_name: name,
      file_sha256: sha256,
      adjust_stock: adjustStock,
      rows: mapRows(headers, rows, { ...o, mapping: map, today: c.today }),
    },
  });
  if (error) return fail(error);
  revalidatePath("/", "layout");
  return { ok: true, data };
}
