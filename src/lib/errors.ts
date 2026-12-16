import type { Result } from "./types";
type DbError = { code?: string; message?: string; hint?: string | null; details?: string | null } | null | undefined;
/** Rules the database enforces come back as plain sentences (code P0001). Anything else is kept out of the interface. */
export function friendly(e: DbError): { error: string; code?: string } {
  if (e?.code === "P0001") return { error: e.message ?? "That could not be saved.", code: e.hint ?? undefined };
  if (e?.code === "42501") return { error: "You do not have permission to do this.", code: "FORBIDDEN" };
  if (e?.code === "22P02" || e?.code === "22007" || e?.code === "22008")
    return { error: "One of the values is not valid. Check the dates and amounts.", code: "INVALID" };
  if (e?.code === "23514") return { error: "One of the values is too long or out of range.", code: "INVALID" };
  if (e?.code === "PGRST301" || e?.code === "PGRST303")
    return { error: "Your session has ended. Sign in again.", code: "SIGNED_OUT" };
  if (/fetch failed|network|ECONN/i.test(e?.message ?? ""))
    return { error: "We could not reach BizMind. Check your connection and try again.", code: "NETWORK" };
  return { error: "That did not save. Try again, and contact support if it keeps happening.", code: "UNKNOWN" };
}
export const fail = (e: DbError): Extract<Result, { ok: false }> => ({ ok: false, ...friendly(e) });
