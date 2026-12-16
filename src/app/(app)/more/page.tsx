import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { logout, switchBusiness } from "@/app/actions/account";
import { PageHead } from "@/components/ui/basics";
import { Button } from "@/components/ui/button";
import { Submit } from "@/components/ui/submit";
import { MENU } from "@/lib/menu";
import { requireBusiness } from "@/lib/session";
export const metadata: Metadata = { title: "More" };
export default async function Page() {
  const c = await requireBusiness();
  return (
    <>
      <PageHead
        title="More"
        sub={c.profile?.full_name ? `${c.profile.full_name}, ${c.business.name}` : c.business.name}
      />
      {MENU.map((s) => (
        <section key={s.title} className="mb-6">
          <h2 className="mb-2 font-bold">{s.title}</h2>
          <ul className="book">
            {s.items.map((i) => (
              <li key={i.href} className="border-line border-b last:border-0">
                <Link
                  href={i.href}
                  className="hover:bg-navy-soft flex min-h-16 items-center justify-between gap-3 px-4 py-2.5"
                >
                  <span>
                    <span className="block font-semibold">{i.label}</span>
                    <span className="text-muted block text-sm">{i.note}</span>
                  </span>
                  <ChevronRight className="text-muted size-5 shrink-0" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <div className="flex flex-wrap items-end gap-3">
        {c.businesses.length > 1 && (
          <form action={switchBusiness} className="flex items-end gap-2">
            <label className="text-sm font-semibold">
              Switch business
              <select name="business" defaultValue={c.business.id} className="control mt-1">
                {c.businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
            <Submit variant="outline">Switch</Submit>
          </form>
        )}
        <Button asChild variant="outline">
          <Link href="/onboarding">Add another business</Link>
        </Button>
        {c.isAdmin && (
          <Button asChild variant="outline">
            <Link href="/admin">BizMind admin</Link>
          </Button>
        )}
        <form action={logout}>
          <Submit variant="outline">Sign out</Submit>
        </form>
      </div>
    </>
  );
}
