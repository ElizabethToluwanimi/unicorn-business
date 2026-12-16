// Joins every migration into supabase/setup-all.sql, for a one-paste setup in the Supabase SQL Editor.
// Run `npm run build:setup-sql` after adding a migration. A test fails if the file is out of date.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => fileURLToPath(new URL(`../supabase/${p}`, import.meta.url));
export function setupSql() {
  const files = readdirSync(at("migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  return [
    "-- BizMind: complete database setup. Paste ALL of this into the Supabase SQL Editor of an EMPTY project and press Run once.",
    "-- It is all or nothing: if any part fails, nothing is kept and you can safely run it again.",
    "begin;",
    "do $$ begin if to_regclass('public.businesses') is not null then raise exception 'BizMind is already set up here. Nothing was changed. Run check-setup.sql to see its status.'; end if; end $$;",
    ...files.map((f) => `\n-- ======== ${f} ========\n${readFileSync(at(`migrations/${f}`), "utf8").trim()}`),
    "\ncommit;\n",
    readFileSync(at("check-setup.sql"), "utf8"),
  ].join("\n");
}
if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(at("setup-all.sql"), setupSql());
