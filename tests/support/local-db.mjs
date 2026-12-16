// Starts a throwaway Postgres cluster and applies the real migrations to it.
// Set TEST_DATABASE_URL to use your own empty database instead.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, chownSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const here = path.dirname(fileURLToPath(import.meta.url));
const migrations = path.join(here, "../../supabase/migrations");

function binDir() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  const base = "/usr/lib/postgresql";
  if (existsSync(base)) {
    const v = readdirSync(base)
      .sort((a, b) => Number(b) - Number(a))
      .find((x) => existsSync(`${base}/${x}/bin/initdb`));
    if (v) return `${base}/${v}/bin`;
  }
  for (const d of ["/opt/homebrew/opt/postgresql@16/bin", "/usr/local/opt/postgresql@16/bin"])
    if (existsSync(d)) return d;
  throw new Error("Postgres 15+ was not found. Install it, set PG_BIN, or set TEST_DATABASE_URL.");
}

export async function startDatabase(port = 54999) {
  let url = process.env.TEST_DATABASE_URL,
    stop = async () => {};
  if (!url) {
    const bin = binDir(),
      dir = mkdtempSync(path.join(tmpdir(), "bizmind-pg-"));
    const root = process.getuid?.() === 0;
    if (root) {
      const uid = Number(execFileSync("id", ["-u", "postgres"]).toString()),
        gid = Number(execFileSync("id", ["-g", "postgres"]).toString());
      chownSync(dir, uid, gid);
    }
    const run = (cmd, args) =>
      root
        ? execFileSync("runuser", ["-u", "postgres", "--", `${bin}/${cmd}`, ...args], { stdio: "ignore", cwd: "/tmp" })
        : execFileSync(`${bin}/${cmd}`, args, { stdio: "ignore" });
    run("initdb", ["-D", `${dir}/data`, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C.UTF-8"]);
    run("pg_ctl", ["-D", `${dir}/data`, "-o", `-p ${port} -k ${dir} -c fsync=off`, "-l", `${dir}/log`, "-w", "start"]);
    url = `postgres://postgres@127.0.0.1:${port}/postgres`;
    stop = async () => {
      run("pg_ctl", ["-D", `${dir}/data`, "-m", "immediate", "stop"]);
      rmSync(dir, { recursive: true, force: true });
    };
  }
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  await db.query(readFileSync(path.join(here, "bootstrap.sql"), "utf8"));
  for (const f of readdirSync(migrations).sort()) {
    try {
      await db.query(readFileSync(path.join(migrations, f), "utf8"));
    } catch (e) {
      await db.end();
      await stop();
      throw new Error(`${f}: ${e.message} (position ${e.position}; ${e.where ?? ""})`);
    }
  }
  await db.end();
  return { url, stop };
}
