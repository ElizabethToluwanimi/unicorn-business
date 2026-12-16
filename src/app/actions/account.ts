"use server";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { fail } from "@/lib/errors";
import { BUSINESS_COOKIE, getContext } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { BUSINESS_CATEGORIES, CURRENCIES } from "@/lib/format";
import type { Result } from "@/lib/types";

export type FormState = { error?: string; message?: string; values?: Record<string, string> } | null;
const origin = async () => {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
};
const keep = (f: FormData) =>
  Object.fromEntries(
    [...f.entries()].filter(([k, v]) => typeof v === "string" && !k.startsWith("$") && k !== "password") as [
      string,
      string,
    ][],
  );
/** Only paths inside the app; "//evil.com" and "/\evil.com" are refused. */
const safeNext = (v: unknown) => (typeof v === "string" && /^\/(?![/\\])/.test(v) ? v : "/home");
const authMessage = (e: { code?: string; status?: number; message: string }) =>
  e.code === "invalid_credentials"
    ? "The email or password is not correct."
    : e.code === "email_not_confirmed"
      ? "Confirm your email first. Check your inbox for our link."
      : e.code === "over_email_send_rate_limit" || e.status === 429
        ? "Too many attempts. Wait a few minutes and try again."
        : e.code === "weak_password"
          ? "Choose a stronger password."
          : e.code === "same_password"
            ? "Choose a password you have not used here before."
            : /fetch failed/.test(e.message)
              ? "We could not reach BizMind. Check your connection and try again."
              : "That did not work. Try again.";
const password = z
  .string()
  .min(8, "Use at least 8 characters for your password.")
  .max(72, "That password is too long.");

export async function register(_: FormState, f: FormData): Promise<FormState> {
  const v = z
    .object({
      full_name: z.string().trim().min(2, "Enter your full name.").max(120),
      email: z.email("Enter a valid email address."),
      phone: z
        .string()
        .trim()
        .regex(/^\+?[\d\s-]{7,20}$/, "Enter a valid phone number."),
      password,
    })
    .safeParse(Object.fromEntries(f));
  if (!v.success) return { error: v.error.issues[0].message, values: keep(f) };
  const db = await createClient();
  const { data: open } = await db.from("app_settings").select("value").eq("key", "signups_open").maybeSingle();
  if (open?.value === false) return { error: "New accounts are closed for now.", values: keep(f) };
  const { data, error } = await db.auth.signUp({
    email: v.data.email,
    password: v.data.password,
    options: {
      data: { full_name: v.data.full_name, phone: v.data.phone },
      emailRedirectTo: `${await origin()}/auth/confirm?next=/onboarding`,
    },
  });
  if (error)
    return {
      error:
        error.code === "user_already_exists"
          ? "That email already has an account. Sign in instead."
          : authMessage(error),
      values: keep(f),
    };
  redirect(data.session ? "/onboarding" : `/check-email?email=${encodeURIComponent(v.data.email)}`);
}
export async function login(_: FormState, f: FormData): Promise<FormState> {
  const db = await createClient();
  const { error } = await db.auth.signInWithPassword({
    email: String(f.get("email") ?? "").trim(),
    password: String(f.get("password") ?? ""),
  });
  if (error) return { error: authMessage(error), values: keep(f) };
  redirect(safeNext(f.get("next")));
}
export async function logout() {
  const db = await createClient();
  await db.auth.signOut({ scope: "local" });
  (await cookies()).delete(BUSINESS_COOKIE);
  redirect("/login");
}
export async function requestReset(_: FormState, f: FormData): Promise<FormState> {
  const db = await createClient();
  const { error } = await db.auth.resetPasswordForEmail(String(f.get("email") ?? "").trim(), {
    redirectTo: `${await origin()}/auth/confirm?next=/reset-password`,
  });
  if (error?.status === 429) return { error: authMessage(error), values: keep(f) };
  return { message: "If that email has an account, a reset link is on its way. It can take a few minutes." }; // Same answer either way, so nobody can test which emails are registered.
}
export async function resendConfirmation(_: FormState, f: FormData): Promise<FormState> {
  const db = await createClient();
  const { error } = await db.auth.resend({
    type: "signup",
    email: String(f.get("email") ?? ""),
    options: { emailRedirectTo: `${await origin()}/auth/confirm?next=/onboarding` },
  });
  return error ? { error: authMessage(error) } : { message: "We sent the link again." };
}
export async function setPassword(_: FormState, f: FormData): Promise<FormState> {
  const v = password.safeParse(f.get("password"));
  if (!v.success) return { error: v.error.issues[0].message };
  if (f.get("password") !== f.get("confirm")) return { error: "The two passwords are not the same." };
  const db = await createClient();
  const { error } = await db.auth.updateUser({ password: v.data });
  if (error) return { error: authMessage(error) };
  redirect("/home");
}

export async function createBusiness(_: FormState, f: FormData): Promise<FormState> {
  const v = z
    .object({
      name: z.string().trim().min(1, "Enter your business name.").max(120),
      category: z.enum(BUSINESS_CATEGORIES, "Choose a category."),
      location: z.string().trim().max(160),
      currency: z.enum(CURRENCIES.map((c) => c.code)),
      description: z.string().trim().max(500).optional(),
    })
    .safeParse(Object.fromEntries(f));
  if (!v.success) return { error: v.error.issues[0].message, values: keep(f) };
  const c = await getContext();
  if (!c) redirect("/login");
  const { data, error } = await c.db.rpc("create_business", { p: { ...v.data, phone: c.profile?.phone } });
  if (error) return { error: fail(error).error, values: keep(f) };
  (await cookies()).set(BUSINESS_COOKIE, data as string, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && !process.env.ALLOW_HTTP,
    path: "/",
    maxAge: 31536000,
  });
  revalidatePath("/", "layout");
  redirect("/onboarding/records");
}
export async function switchBusiness(f: FormData) {
  (await cookies()).set(BUSINESS_COOKIE, String(f.get("business")), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 31536000,
  });
  revalidatePath("/", "layout");
  redirect("/home");
}

const settings = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.string().max(60),
  location: z.string().trim().max(160),
  description: z.string().trim().max(500),
  address: z.string().trim().max(300),
  phone: z.string().trim().max(30),
  email: z.union([z.literal(""), z.email("Enter a valid email address.")]),
  registration_info: z.string().trim().max(160),
  default_terms: z.string().trim().max(3000),
  quote_validity_days: z.coerce.number().int("Enter whole days.").min(1, "Enter at least 1 day.").max(365),
});
export async function saveBusiness(_: FormState, f: FormData): Promise<FormState> {
  const c = await getContext();
  if (!c?.business) return { error: "Sign in again." };
  const v = settings.safeParse(Object.fromEntries(f));
  if (!v.success) return { error: v.error.issues[0].message };
  const days = f
    .getAll("open_days")
    .map(Number)
    .filter((n) => n >= 1 && n <= 7);
  if (!days.length) return { error: "Choose at least one day you are open." };
  const { data, error } = await c.db
    .from("businesses")
    .update({ ...v.data, open_days: days })
    .eq("id", c.business.id)
    .select("id");
  if (error || !data?.length)
    return { error: error ? fail(error).error : "Only the owner or a manager can change this." };
  revalidatePath("/", "layout");
  return { message: "Business details saved." };
}
export async function saveNotificationPrefs(prefs: Record<string, boolean>): Promise<Result<null>> {
  const c = await getContext();
  if (!c?.business) return { ok: false, error: "Sign in again." };
  const v = z.record(z.string().max(40), z.boolean()).safeParse(prefs);
  if (!v.success) return { ok: false, error: "That did not save." };
  const { data, error } = await c.db
    .from("businesses")
    .update({ notification_prefs: v.data })
    .eq("id", c.business.id)
    .select("id");
  if (error || !data?.length) return { ok: false, error: "Only the owner or a manager can change this." };
  revalidatePath("/", "layout");
  return { ok: true, data: null };
}
export async function uploadLogo(_: FormState, f: FormData): Promise<FormState> {
  const c = await getContext();
  const file = f.get("logo");
  if (!c?.business || !c.canManage) return { error: "Only the owner or a manager can change this." };
  if (!(file instanceof File) || !file.size) return { error: "Choose an image first." };
  if (file.size > 1048576) return { error: "Use an image under 1 MB." };
  const buf = Buffer.from(await file.arrayBuffer());
  const png = buf.subarray(0, 4).toString("hex") === "89504e47",
    jpg = buf.subarray(0, 3).toString("hex") === "ffd8ff";
  if (!png && !jpg) return { error: "Use a PNG or JPG image." };
  const path = `${c.business.id}/${crypto.randomUUID()}.${png ? "png" : "jpg"}`;
  const up = await c.db.storage.from("logos").upload(path, buf, { contentType: png ? "image/png" : "image/jpeg" });
  if (up.error) return { error: "The logo did not upload. Try again." };
  const { error } = await c.db.from("businesses").update({ logo_path: path }).eq("id", c.business.id);
  if (error) return { error: fail(error).error };
  revalidatePath("/", "layout");
  return { message: "Logo saved." };
}
export async function openTicket(_: FormState, f: FormData): Promise<FormState> {
  const c = await getContext();
  if (!c) return { error: "Sign in again." };
  const subject = String(f.get("subject") ?? "").trim(),
    message = String(f.get("message") ?? "").trim();
  if (!subject || !message) return { error: "Write a subject and a message.", values: keep(f) };
  const { data: ok } = await c.db.rpc("hit_rate_limit", { action: "ticket", max_hits: 5, window_seconds: 3600 });
  if (ok === false) return { error: "You have sent several messages. Wait an hour and try again.", values: keep(f) };
  const { error } = await c.db.from("support_tickets").insert({
    user_id: c.user.id,
    business_id: c.business?.id ?? null,
    subject: subject.slice(0, 160),
    message: message.slice(0, 4000),
  });
  if (error) return { error: fail(error).error, values: keep(f) };
  revalidatePath("/support");
  return { message: "Message sent. We will reply here." };
}
export async function adminAction(act: string, p: Record<string, unknown>): Promise<Result<null>> {
  const c = await getContext();
  if (!c) return { ok: false, error: "Sign in again." };
  const { error } = await c.db.rpc("admin_action", { act, p });
  if (error) return fail(error);
  revalidatePath("/admin", "layout");
  return { ok: true, data: null };
}
