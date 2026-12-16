import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";
import { isSetupError } from "./errors";
import { todayIn } from "./periods";
import type { Business } from "./types";

export const BUSINESS_COOKIE = "bm_business";
export const getUser = cache(async () => {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  return { db, user };
});

/** The signed-in user and the business they are working in, or null when either is missing. */
export const getContext = cache(async () => {
  const { db, user } = await getUser();
  if (!user) return null;
  const [{ data: profile }, { data: members }, { data: businesses, error }, { data: adminRow }] = await Promise.all([
    db.from("profiles").select("full_name,email,phone,suspended_at").eq("id", user.id).maybeSingle(),
    db.from("business_members").select("business_id,role").eq("user_id", user.id),
    db.from("businesses").select("*").order("created_at"),
    db.from("platform_admins").select("user_id").eq("user_id", user.id).maybeSingle(),
  ]);
  // A dropped connection must not look like "no business yet", or an owner would be sent to set up a second one.
  if (error && !isSetupError(error)) throw new Error(error.message);
  const list = (businesses ?? []) as Business[];
  const wanted = (await cookies()).get(BUSINESS_COOKIE)?.value;
  const business = list.find((b) => b.id === wanted) ?? list[0] ?? null;
  const role = (members ?? []).find((m) => m.business_id === business?.id)?.role as
    "owner" | "manager" | "staff" | undefined;
  return {
    db,
    user,
    profile,
    business,
    businesses: list,
    role: role ?? "staff",
    isAdmin: !!adminRow,
    suspended: !!profile?.suspended_at,
    today: todayIn(business?.timezone),
    canManage: role === "owner" || role === "manager",
  };
});
type Ctx = NonNullable<Awaited<ReturnType<typeof getContext>>>;
export type BusinessContext = Omit<Ctx, "business"> & { business: Business };

export async function requireBusiness(): Promise<BusinessContext> {
  const c = await getContext();
  if (!c) redirect("/login");
  if (c.suspended) redirect("/suspended");
  if (!c.business) redirect("/onboarding");
  return c as BusinessContext;
}
export async function requireAdmin() {
  const c = await getContext();
  if (!c) redirect("/login");
  if (!c.isAdmin) redirect("/home");
  return c;
}
/** For reads that must not fail quietly: an error becomes the page's error screen, never a zero. */
export function must<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}
