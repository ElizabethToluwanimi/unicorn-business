import { BottomNav, Sidebar } from "@/components/nav";
import { MENU } from "@/lib/menu";
import { requireBusiness } from "@/lib/session";
import { Toaster } from "@/components/toast";
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const c = await requireBusiness();
  return (
    <div className="lg:flex">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-white focus:p-3"
      >
        Skip to content
      </a>
      <Sidebar
        business={c.business.name}
        links={MENU.flatMap((s) => s.items).map(({ href, label }) => ({ href, label }))}
      />
      <main id="main" className="mx-auto w-full max-w-5xl min-w-0 px-4 pt-5 pb-40 sm:px-6 lg:pt-8 lg:pb-16">
        {children}
      </main>
      <BottomNav />
      <Toaster />
    </div>
  );
}
