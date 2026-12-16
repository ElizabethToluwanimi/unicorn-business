// Production build pointed at the local stand-in, for end-to-end tests.
import { spawnSync } from "node:child_process";
import { ANON, SERVICE } from "./supabase-standin.mjs";
const r = spawnSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], {
  stdio: "inherit",
  env: {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON,
    SUPABASE_SERVICE_ROLE_KEY: SERVICE,
    NEXT_PUBLIC_SITE_URL: "http://localhost:3100",
  },
});
process.exit(r.status ?? 1);
