import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
/** Keeps failures visible to administrators. Never log amounts, names or file contents. */
export async function logError(db: SupabaseClient, area: string, message: string, detail?: string) {
  console.error(`[${area}]`, message);
  try {
    await db.rpc("log_system_error", { area, message, detail: detail ?? null });
  } catch {
    /* the console line above is the fallback */
  }
}
