import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
// Handles both link styles Supabase can send: ?token_hash=&type= and ?code=.
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams,
    next = q.get("next") ?? "/home",
    to = /^\/(?![/\\])/.test(next) ? next : "/home";
  const db = await createClient();
  const hash = q.get("token_hash"),
    type = q.get("type") as EmailOtpType | null,
    code = q.get("code");
  const { error } =
    hash && type
      ? await db.auth.verifyOtp({ token_hash: hash, type })
      : code
        ? await db.auth.exchangeCodeForSession(code)
        : { error: new Error("missing") };
  const url = request.nextUrl.clone();
  const [path, search = ""] = (error ? "/login?link=expired" : to).split("?");
  url.pathname = path;
  url.search = search;
  return NextResponse.redirect(url);
}
