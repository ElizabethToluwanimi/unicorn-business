import Link from "next/link";
import { Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "./ui/button";
export function SearchBar({
  path,
  q,
  placeholder,
  filters,
  filter,
  name = "filter",
}: {
  path: string;
  q?: string;
  placeholder: string;
  filters?: [string, string][];
  filter?: string;
  name?: string;
}) {
  const href = (f: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (f) p.set(name, f);
    const s = p.toString();
    return s ? `${path}?${s}` : path;
  };
  return (
    <div className="mb-4 space-y-3">
      <form role="search" className="flex gap-2">
        {filter && <input type="hidden" name={name} value={filter} />}
        <label className="relative flex-1">
          <span className="sr-only">{placeholder}</span>
          <Search className="text-muted pointer-events-none absolute top-3.5 left-3 size-5" aria-hidden />
          <input type="search" name="q" defaultValue={q} placeholder={placeholder} className="control pl-10" />
        </label>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      {filters && (
        <nav aria-label="Filter" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {filters.map(([k, l]) => (
            <Link
              key={k}
              href={href(k)}
              aria-current={(filter ?? "") === k ? "true" : undefined}
              className={cn(
                "inline-flex min-h-11 shrink-0 items-center rounded-lg px-3.5 text-sm font-semibold",
                (filter ?? "") === k
                  ? "bg-navy text-white"
                  : "border-line text-navy hover:bg-navy-soft border bg-white",
              )}
            >
              {l}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
export const ListRow = ({
  href,
  title,
  note,
  right,
  rightNote,
  badge,
}: {
  href: string;
  title: string;
  note?: React.ReactNode;
  right?: React.ReactNode;
  rightNote?: React.ReactNode;
  badge?: React.ReactNode;
}) => (
  <li className="border-line hover:bg-navy-soft relative flex items-center justify-between gap-4 border-b px-4 py-3 last:border-0">
    <div className="min-w-0">
      <Link href={href} className="block truncate font-semibold after:absolute after:inset-0">
        {title}
      </Link>
      {note && <p className="text-muted truncate text-sm">{note}</p>}
      {badge && <p className="mt-1">{badge}</p>}
    </div>
    {right !== undefined && (
      <div className="shrink-0 text-right">
        <p className="font-bold">{right}</p>
        {rightNote && <p className="text-muted text-sm">{rightNote}</p>}
      </div>
    )}
  </li>
);
