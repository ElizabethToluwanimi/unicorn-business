"use server";
import { revalidatePath } from "next/cache";
import { fail } from "@/lib/errors";
import { getContext, type BusinessContext } from "@/lib/session";
import { processDocument } from "@/lib/scan/process";
import { parseNote } from "@/lib/scan/parse-note";
import type { Result } from "@/lib/types";
async function ctx() {
  const c = await getContext();
  return c?.business && !c.suspended ? (c as BusinessContext) : null;
}
const out: Result<never> = { ok: false, error: "Your session has ended. Sign in again." };
export async function readNote(text: string): Promise<Result<{ id: string }>> {
  const c = await ctx();
  if (!c) return out;
  const t = text.trim().slice(0, 5000);
  if (!t) return { ok: false, error: "Write or say what happened first." };
  const { data, error } = await c.db
    .from("uploaded_documents")
    .insert({ business_id: c.business.id, kind: "note", raw_text: t, status: "uploaded", created_by: c.user.id })
    .select("id")
    .single();
  if (error) return fail(error);
  const r = await processDocument(c, data.id);
  revalidatePath("/scan");
  return r.ok ? { ok: true, data: { id: data.id } } : { ok: false, error: r.error, code: r.code };
}
/** For a page that could not be read: the owner types what it says, next to the picture. */
export async function typeRecords(id: string, text: string): Promise<Result<{ found: number }>> {
  const c = await ctx();
  if (!c) return out;
  const x = parseNote(text.slice(0, 5000), c.today);
  if (!x.length)
    return {
      ok: false,
      error: "We could not find any records in that. Write each one like: Sarah 2 dresses 60k paid 40k.",
    };
  const b = c.business.id;
  const { count } = await c.db
    .from("document_extractions")
    .select("id", { count: "exact", head: true })
    .eq("document_id", id)
    .eq("business_id", b);
  const { error } = await c.db.from("document_extractions").insert(
    x.map((e, i) => ({
      business_id: b,
      document_id: id,
      position: (count ?? 0) + i + 1,
      kind: e.kind,
      data: e,
      confidence: e.confidence,
    })),
  );
  if (error) return fail(error);
  await c.db.from("uploaded_documents").update({ status: "review", error: null }).eq("id", id).eq("business_id", b);
  revalidatePath(`/scan/${id}`);
  return { ok: true, data: { found: x.length } };
}
