import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient as createPlain } from "@supabase/supabase-js";
import { cookies } from "next/headers";

export function env(name: "NEXT_PUBLIC_SUPABASE_URL" | "NEXT_PUBLIC_SUPABASE_ANON_KEY" | "SUPABASE_SERVICE_ROLE_KEY") {
  const v = process.env[name]; if (!v) throw new Error(`${name} is not set. See .env.example.`); return v;
}
/** Acts as the signed-in user. Row-level security applies to everything it does. */
export async function createClient() {
  const jar = await cookies();
  return createServerClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    cookies: { getAll: () => jar.getAll(), setAll: (list) => { try { list.forEach(({ name, value, options }) => jar.set(name, value, options)); } catch { /* Server Components cannot set cookies; proxy.ts refreshes the session instead. */ } } },
  });
}
/** Bypasses row-level security. Used only by the Paystack webhook, after its signature is verified. */
export const createServiceClient = () => createPlain(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
