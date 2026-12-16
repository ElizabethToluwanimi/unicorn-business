import "server-only";
import type { BusinessContext } from "../session";
import { AiError, providers } from "../ai/provider";
import { logError } from "../log";
import { readDocument } from "./read-document";
import { parseNote } from "./parse-note";
import type { Extraction } from "./extraction";
export type ProcessResult = { ok: true; found: number } | { ok: false; error: string; code: string };
export const UNREADABLE = "We couldn't read this page clearly. Try taking another picture.";
async function preferred(c: BusinessContext) {
  const { data } = await c.db.from("app_settings").select("value").eq("key", "ai_provider").maybeSingle();
  return (data?.value as string) ?? "auto";
}
export async function quota(c: BusinessContext, metric: "scans" | "questions") {
  const { data } = await c.db.rpc("get_usage", { b: c.business.id });
  const limit = data?.limits?.[metric] as number | null | undefined,
    used = (data?.used?.[metric] as number) ?? 0;
  return {
    limit: limit ?? null,
    used,
    left: limit == null ? Infinity : Math.max(0, limit - used),
    plan: data?.plan_name as string,
  };
}

/** Reads one document into proposed records. Nothing is saved to the books here. Records already reviewed are never touched. */
export async function processDocument(c: BusinessContext, id: string): Promise<ProcessResult> {
  const b = c.business.id,
    { data: d } = await c.db.from("uploaded_documents").select("*").eq("id", id).eq("business_id", b).maybeSingle();
  if (!d) return { ok: false, error: "That document was not found.", code: "NOT_FOUND" };
  const set = (x: object) => c.db.from("uploaded_documents").update(x).eq("id", id);
  const stop = async (error: string, code: string, status = "failed"): Promise<ProcessResult> => {
    await set({ status, error });
    return { ok: false, error, code };
  };
  const note = d.kind === "note",
    ai = providers().length > 0;
  const q = ai ? await quota(c, "scans") : null;
  const useAi = ai && !!q && q.left > 0;
  if (!useAi && !note)
    return ai
      ? stop(
          `You have used all ${q!.limit} scans on the ${q!.plan} plan this month. The picture is saved, and you can still type in what it says.`,
          "LIMIT",
          "uploaded",
        )
      : stop(
          "Automatic reading is not switched on yet. The picture is saved, and you can type in what it says below.",
          "NOT_CONFIGURED",
          "uploaded",
        );
  await set({ status: "processing", error: null });
  let records: Extraction[] = [],
    text: string | null = d.raw_text,
    provider = "built-in",
    dropped = 0;
  if (useAi) {
    try {
      let file;
      if (!note) {
        const dl = await c.db.storage.from("documents").download(d.storage_path);
        if (dl.error) throw new Error(`storage: ${dl.error.message}`);
        file = {
          mime: d.mime_type,
          base64: Buffer.from(await dl.data.arrayBuffer()).toString("base64"),
          name: d.file_name ?? undefined,
        };
      }
      const r = await readDocument(d.kind, c.today, { file, text: d.raw_text ?? undefined }, await preferred(c));
      records = r.records;
      dropped = r.dropped;
      provider = `${r.provider}/${r.model}`;
      if (!note) text = r.transcription || null;
      await Promise.all([
        c.db.rpc("consume_usage", { b, m: "scans" }),
        c.db.from("ai_interactions").insert({
          business_id: b,
          user_id: c.user.id,
          kind: "extraction",
          intent: d.kind,
          provider: r.provider,
          model: r.model,
          input_tokens: r.inputTokens,
          output_tokens: r.outputTokens,
          ok: r.readable,
        }),
      ]);
      if (!note && (!r.readable || !records.length)) {
        await set({ raw_text: text });
        return stop(UNREADABLE, "UNREADABLE");
      }
    } catch (e) {
      await Promise.all([
        logError(c.db, "scan", (e as Error).message),
        c.db
          .from("ai_interactions")
          .insert({ business_id: b, user_id: c.user.id, kind: "extraction", intent: d.kind, ok: false }),
      ]);
      if (!note)
        return stop(
          e instanceof AiError && e.retryable
            ? "The reading service is busy. Your picture is saved. Try again in a minute."
            : "The page could not be read this time. Your picture is saved, so you can try again.",
          "AI_FAILED",
        );
    }
  }
  if (note && !records.length) {
    records = parseNote(d.raw_text ?? "", c.today);
    provider = "built-in";
  }
  if (!records.length)
    return stop(
      "We could not find any records in this note. Write each one like: Sarah 2 dresses 60k paid 40k.",
      "EMPTY",
    );
  await c.db.from("document_extractions").delete().eq("document_id", id).eq("business_id", b).eq("status", "pending");
  const { count } = await c.db
    .from("document_extractions")
    .select("id", { count: "exact", head: true })
    .eq("document_id", id)
    .eq("business_id", b);
  const ins = await c.db.from("document_extractions").insert(
    records.map((x, i) => ({
      business_id: b,
      document_id: id,
      position: (count ?? 0) + i + 1,
      kind: x.kind,
      data: x,
      confidence: x.confidence,
    })),
  );
  if (ins.error) {
    await logError(c.db, "scan", ins.error.message);
    return stop("The page was read but the results did not save. Try again.", "SAVE_FAILED");
  }
  await set({
    status: "review",
    raw_text: text,
    provider,
    error: dropped
      ? `${dropped} line${dropped === 1 ? "" : "s"} could not be turned into a record. Compare with the original.`
      : null,
  });
  return { ok: true, found: records.length };
}
