import type { Metadata } from "next";
import Link from "next/link";
import { Toaster } from "@/components/toast";
import { requireAdmin } from "@/lib/session";
export const metadata: Metadata = { title: "Admin", robots: { index: false } };
const L = [
  ["", "Overview"],
  ["users", "Users"],
  ["businesses", "Businesses"],
  ["payments", "Payments"],
  ["plans", "Plans"],
  ["tickets", "Support"],
  ["errors", "Errors"],
  ["settings", "Settings"],
  ["audit", "Admin history"],
];
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return (
    <div className="min-h-dvh">
      <header className="bg-navy text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <span className="text-lg font-extrabold">BizMind admin</span>
          <Link href="/home" className="inline-flex min-h-11 items-center text-sm font-semibold">
            Back to my business
          </Link>
        </div>
        <nav aria-label="Admin" className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-3 pb-2">
          {L.map(([k, l]) => (
            <Link
              key={k}
              href={`/admin${k && `/${k}`}`}
              className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-3 text-sm font-semibold hover:bg-white/15"
            >
              {l}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      <Toaster />
    </div>
  );
}
