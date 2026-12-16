import { redirect } from "next/navigation";
import { getContext } from "@/lib/session";
import { logout } from "@/app/actions/account";
export default async function Layout({ children }: { children: React.ReactNode }) {
  const c = await getContext();
  if (!c) redirect("/login");
  if (c.suspended) redirect("/suspended");
  return (
    <main className="mx-auto w-full max-w-lg px-5 py-8">
      <div className="mb-8 flex items-center justify-between">
        <span className="text-navy text-2xl font-extrabold">BizMind</span>
        <form action={logout}>
          <button className="text-link min-h-11 px-2 text-sm font-semibold">Sign out</button>
        </form>
      </div>
      {children}
    </main>
  );
}
