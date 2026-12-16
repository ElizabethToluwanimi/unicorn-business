"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Boxes, ChevronsLeft, ChevronsRight, Home, Menu, NotebookText, Plus, Users } from "lucide-react";
import { cn } from "@/lib/cn";
import { useClientValue } from "@/lib/use-client-value";

const NAV = [
  { href: "/home", label: "Home", icon: Home, match: ["/home"] },
  { href: "/activity", label: "Activity", icon: NotebookText, match: ["/activity", "/record"] },
  { href: "/customers", label: "Customers", icon: Users, match: ["/customers", "/debts", "/follow-ups"] },
  { href: "/inventory", label: "Inventory", icon: Boxes, match: ["/inventory", "/suppliers"] },
  {
    href: "/more",
    label: "More",
    icon: Menu,
    match: [
      "/more",
      "/ask",
      "/scan",
      "/import",
      "/export",
      "/reports",
      "/health",
      "/quotations",
      "/invoices",
      "/goals",
      "/alerts",
      "/settings",
      "/billing",
      "/support",
    ],
  },
];
const on = (path: string, m: string[]) => m.some((x) => path === x || path.startsWith(`${x}/`));
export function BottomNav() {
  const path = usePathname();
  const show =
    ["/home", "/activity", "/customers", "/inventory", "/suppliers", "/debts", "/reports", "/more"].some(
      (p) => path === p,
    ) || /^\/(customers|inventory|suppliers)\/[0-9a-f-]{36}$/.test(path);
  return (
    <div className="no-print lg:hidden">
      {show && (
        <Link
          href="/record"
          className="bg-navy fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 flex min-h-14 items-center gap-2 rounded-full px-5 font-bold text-white shadow-[0_6px_20px_rgba(12,28,56,.35)]"
        >
          <Plus className="size-5" aria-hidden />
          Record
        </Link>
      )}
      <nav
        aria-label="Main"
        className="border-line fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-white pb-[env(safe-area-inset-bottom)]"
      >
        {NAV.map(({ href, label, icon: I, match }) => {
          const a = on(path, match);
          return (
            <Link
              key={href}
              href={href}
              aria-current={a ? "page" : undefined}
              className={cn(
                "flex min-h-16 flex-col items-center justify-center gap-1 text-xs",
                a ? "text-navy font-bold" : "text-muted font-medium",
              )}
            >
              <span className={cn("rounded-full px-3.5 py-0.5", a && "bg-navy-soft")}>
                <I className="size-5" aria-hidden />
              </span>
              {label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
const readSidebar = () => {
  try {
    return localStorage.getItem("bm_sidebar") === "mini";
  } catch {
    return false;
  }
};
export function Sidebar({ business, links }: { business: string; links: { href: string; label: string }[] }) {
  const path = usePathname(),
    saved = useClientValue(readSidebar, false),
    [choice, setChoice] = useState<boolean | null>(null),
    mini = choice ?? saved;
  const toggle = () => {
    setChoice(!mini);
    try {
      localStorage.setItem("bm_sidebar", mini ? "full" : "mini");
    } catch {
      /* storage blocked */
    }
  };
  return (
    <aside
      className={cn(
        "no-print bg-navy sticky top-0 hidden h-dvh shrink-0 flex-col overflow-y-auto text-white lg:flex",
        mini ? "w-[4.75rem]" : "w-60",
      )}
    >
      <div className={cn("flex items-center gap-2 p-4", mini && "justify-center")}>
        {!mini && (
          <Link href="/home" className="min-w-0 flex-1">
            <span className="block text-xl font-extrabold">BizMind</span>
            <span className="block truncate text-sm text-[#b9c7de]">{business}</span>
          </Link>
        )}
        <button
          type="button"
          onClick={toggle}
          aria-label={mini ? "Expand menu" : "Collapse menu"}
          className="rounded-lg p-2.5 hover:bg-white/10"
        >
          {mini ? <ChevronsRight className="size-5" /> : <ChevronsLeft className="size-5" />}
        </button>
      </div>
      <Link
        href="/record"
        aria-label="Record activity"
        className="text-navy hover:bg-navy-soft mx-3 mb-3 flex min-h-12 items-center justify-center gap-2 rounded-lg bg-white font-bold"
      >
        <Plus className="size-5" aria-hidden />
        {!mini && "Record activity"}
      </Link>
      <nav aria-label="Main" className="space-y-1 px-3 pb-6">
        {NAV.map(({ href, label, icon: I, match }) => {
          const a = on(path, match);
          return (
            <div key={href}>
              <Link
                href={href}
                title={mini ? label : undefined}
                aria-label={label}
                aria-current={a ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center gap-3 rounded-lg px-3 font-semibold",
                  mini && "justify-center px-0",
                  a ? "bg-white/15" : "text-[#d5deec] hover:bg-white/10",
                )}
              >
                <I className="size-5 shrink-0" aria-hidden />
                {!mini && label}
              </Link>
              {href === "/more" && !mini && (
                <ul className="mt-1 ml-5 border-l border-white/20 pl-3">
                  {links.map((l) => (
                    <li key={l.href}>
                      <Link
                        href={l.href}
                        aria-current={on(path, [l.href]) ? "page" : undefined}
                        className={cn(
                          "flex min-h-9 items-center rounded px-2 text-sm",
                          on(path, [l.href]) ? "font-bold text-white" : "text-[#b9c7de] hover:text-white",
                        )}
                      >
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
