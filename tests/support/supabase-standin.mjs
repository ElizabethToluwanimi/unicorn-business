// A small stand-in for Supabase's HTTP API, for end-to-end tests only.
// Auth, REST and Storage calls run against a real Postgres with the real migrations, under the caller's own role,
// so row-level security, grants and every database function behave as they do in production.
// It supports only the calls this app makes. It is not a substitute for a check against a real Supabase project.
import { createHmac, randomBytes, randomUUID, scryptSync } from "node:crypto";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { startDatabase } from "./local-db.mjs";

pg.types.setTypeParser(1700, Number);
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(1184, (v) => new Date(v).toISOString());
pg.types.setTypeParser(20, Number);
const SECRET = "test-jwt-secret",
  b64 = (x) => Buffer.from(x).toString("base64url");
export const sign = (p) => {
  const h = `${b64('{"alg":"HS256","typ":"JWT"}')}.${b64(JSON.stringify(p))}`;
  return `${h}.${createHmac("sha256", SECRET).update(h).digest("base64url")}`;
};
const verify = (t) => {
  const [h, p, s] = (t ?? "").split(".");
  if (!s || createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url") !== s) return null;
  const c = JSON.parse(Buffer.from(p, "base64url"));
  return c.exp && c.exp < Date.now() / 1000 ? null : c;
};
const far = 4102444800;
export const ANON = sign({ role: "anon", exp: far }),
  SERVICE = sign({ role: "service_role", exp: far });
const hash = (p, salt = randomBytes(8).toString("hex")) => `${salt}:${scryptSync(p, salt, 32).toString("hex")}`;
const ident = (s) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw Object.assign(new Error(`bad identifier ${s}`), { code: "42601" });
  return `"${s}"`;
};

export async function startStandin(port = 54321) {
  const db = await startDatabase(54998),
    pool = new pg.Pool({ connectionString: db.url, max: 12 }),
    files = mkdtempSync(path.join(tmpdir(), "bm-files-")),
    refresh = new Map(),
    mail = [],
    codes = new Map();
  const admin = async (q, a = []) => (await pool.query(q, a)).rows ?? [];
  async function as(claims, fn) {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify(claims)]);
      await c.query(
        `set local role ${["anon", "authenticated", "service_role"].includes(claims.role) ? claims.role : "anon"}`,
      );
      const r = await fn(c);
      await c.query("commit");
      return r;
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
  }
  const pub = (u) => ({
    id: u.id,
    aud: "authenticated",
    role: "authenticated",
    email: u.email,
    email_confirmed_at: u.email_confirmed_at,
    user_metadata: u.raw_user_meta_data,
    app_metadata: {},
    created_at: u.created_at,
    identities: [{ id: u.id }],
  });
  const session = (u) => {
    const r = randomUUID(),
      now = Math.floor(Date.now() / 1000);
    refresh.set(r, u.id);
    return {
      access_token: sign({
        sub: u.id,
        role: "authenticated",
        email: u.email,
        aud: "authenticated",
        iat: now,
        exp: now + 3600,
        session_id: randomUUID(),
      }),
      token_type: "bearer",
      expires_in: 3600,
      expires_at: now + 3600,
      refresh_token: r,
      user: pub(u),
    };
  };
  const err = (s, code, msg) => ({ status: s, body: { code, error_code: code, msg } });

  async function auth(method, url, body, claims) {
    const p = url.pathname.slice("/auth/v1".length),
      byEmail = async (e) => (await admin("select * from auth.users where email=lower($1)", [e]))[0];
    const link = (kind, token) => {
      const u = new URL(url.searchParams.get("redirect_to") ?? "http://x/");
      if (body.code_challenge) {
        const c = randomUUID();
        codes.set(c, { token, kind, challenge: body.code_challenge });
      }
      u.searchParams.set("token_hash", token);
      u.searchParams.set("type", kind);
      return u.toString();
    };
    if (p === "/signup") {
      if (await byEmail(body.email)) return err(422, "user_already_exists", "User already registered");
      const t = randomUUID();
      const [u] = await admin(
        "insert into auth.users (email,encrypted_password,raw_user_meta_data,confirm_token) values (lower($1),$2,$3,$4) returning *",
        [body.email, hash(body.password), body.data ?? {}, t],
      );
      mail.push({ to: u.email, kind: "signup", link: link("signup", t) });
      return { body: pub(u) };
    }
    if (p === "/resend") {
      const u = await byEmail(body.email);
      if (u) mail.push({ to: u.email, kind: "signup", link: link("signup", u.confirm_token) });
      return { body: {} };
    }
    if (p === "/recover") {
      const u = await byEmail(body.email);
      if (u) {
        const t = randomUUID();
        await admin("update auth.users set recovery_token=$1 where id=$2", [t, u.id]);
        mail.push({ to: u.email, kind: "recovery", link: link("recovery", t) });
      }
      return { body: {} };
    }
    if (p === "/verify") {
      const col = body.type === "recovery" ? "recovery_token" : "confirm_token";
      const [u] = await admin(
        `update auth.users set ${col}=null, email_confirmed_at=coalesce(email_confirmed_at,now()) where ${col}=$1 returning *`,
        [body.token_hash],
      );
      return u ? { body: session(u) } : err(403, "otp_expired", "Email link is invalid or has expired");
    }
    if (p === "/token" && url.searchParams.get("grant_type") === "password") {
      const u = await byEmail(body.email);
      if (!u || hash(body.password, u.encrypted_password.split(":")[0]) !== u.encrypted_password)
        return err(400, "invalid_credentials", "Invalid login credentials");
      return u.email_confirmed_at ? { body: session(u) } : err(400, "email_not_confirmed", "Email not confirmed");
    }
    if (p === "/token") {
      const id = refresh.get(body.refresh_token);
      if (!id) return err(400, "refresh_token_not_found", "Invalid Refresh Token");
      refresh.delete(body.refresh_token);
      return { body: session((await admin("select * from auth.users where id=$1", [id]))[0]) };
    }
    if (p === "/logout") return { status: 204 };
    if (p === "/user") {
      if (!claims?.sub) return err(401, "no_authorization", "missing sub claim");
      if (method === "PUT")
        await admin("update auth.users set encrypted_password=$1 where id=$2", [hash(body.password), claims.sub]);
      const [u] = await admin("select * from auth.users where id=$1", [claims.sub]);
      return u ? { body: pub(u) } : err(403, "user_not_found", "User not found");
    }
    return err(404, "not_found", p);
  }
  function filters(params, args) {
    const one = (col, expr) => {
      let not = false;
      if (expr.startsWith("not.")) {
        not = true;
        expr = expr.slice(4);
      }
      const i = expr.indexOf("."),
        op = expr.slice(0, i),
        v = expr.slice(i + 1),
        c = ident(col);
      let q;
      if (op === "is") q = `${c} is ${{ null: "null", true: "true", false: "false" }[v]}`;
      else if (op === "in")
        q = `${c}::text = any($${args.push(
          v
            .slice(1, -1)
            .split(",")
            .map((x) => x.replace(/^"|"$/g, "")),
        )}::text[])`;
      else {
        const o = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=", ilike: "ilike", like: "like" }[op];
        if (!o) throw new Error(`stand-in: unsupported filter ${op}`);
        q = `${c} ${o} $${args.push(op.includes("like") ? v.replace(/\*/g, "%") : v)}`;
      }
      return not ? `not (${q})` : q;
    };
    const out = [];
    for (const [k, v] of params) {
      if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(k)) continue;
      if (k === "or")
        out.push(
          `(${v
            .slice(1, -1)
            .split(",")
            .map((x) => {
              const i = x.indexOf(".");
              return one(x.slice(0, i), x.slice(i + 1));
            })
            .join(" or ")})`,
        );
      else out.push(one(k, v));
    }
    return out.length ? ` where ${out.join(" and ")}` : "";
  }
  async function rest(method, url, body, claims, headers) {
    const name = url.pathname.slice("/rest/v1/".length),
      q = url.searchParams,
      prefer = headers.prefer ?? "",
      single = (headers.accept ?? "").includes("pgrst.object");
    return as(claims, async (c) => {
      if (name.startsWith("rpc/")) {
        const keys = Object.keys(body ?? {}),
          vals = keys.map((k) => (body[k] !== null && typeof body[k] === "object" ? JSON.stringify(body[k]) : body[k]));
        const r = await c.query({
          text: `select public.${ident(name.slice(4))}(${keys.map((k, i) => `${ident(k)} => $${i + 1}`).join(",")}) r`,
          values: vals,
        });
        return { body: r.rows[0]?.r === "" ? null : (r.rows[0]?.r ?? null) };
      }
      const t = `public.${ident(name)}`,
        cols = (q.get("select") ?? "*")
          .split(",")
          .map((x) => (x === "*" ? "*" : ident(x.trim())))
          .join(","),
        args = [],
        ret = prefer.includes("return=representation");
      let r, total;
      if (method === "GET" || method === "HEAD") {
        const w = filters(q, args);
        const ord = (q.get("order") ?? "")
          .split(",")
          .filter(Boolean)
          .map((x) => {
            const [a, ...m] = x.split(".");
            return `${ident(a)} ${m.includes("desc") ? "desc" : "asc"}${m.includes("nullsfirst") ? " nulls first" : m.includes("nullslast") ? " nulls last" : ""}`;
          })
          .join(",");
        if (prefer.includes("count=exact"))
          total = Number((await c.query(`select count(*) n from ${t}${w}`, args)).rows[0].n);
        r = await c.query(
          `select ${cols} from ${t}${w}${ord ? ` order by ${ord}` : ""} limit ${Math.min(1000, Number(q.get("limit") ?? 1000))} offset ${Number(q.get("offset") ?? 0)}`,
          args,
        );
      } else if (method === "POST") {
        const rows = Array.isArray(body) ? body : [body],
          keys = [...new Set(rows.flatMap(Object.keys))];
        const conflict = q.get("on_conflict");
        const vals = rows
          .map(
            (x) =>
              `(${keys
                .map((k) => {
                  const v = x[k] ?? null;
                  return `$${args.push(v !== null && typeof v === "object" ? JSON.stringify(v) : v)}`;
                })
                .join(",")})`,
          )
          .join(",");
        r = await c.query(
          `insert into ${t} (${keys.map(ident).join(",")}) values ${vals}${conflict ? ` on conflict (${conflict.split(",").map(ident).join(",")}) do update set ${keys.map((k) => `${ident(k)}=excluded.${ident(k)}`).join(",")}` : ""}${ret ? ` returning ${cols}` : ""}`,
          args,
        );
      } else if (method === "PATCH") {
        const set = Object.entries(body)
          .map(
            ([k, v]) =>
              `${ident(k)}=$${args.push(v !== null && typeof v === "object" && !Array.isArray(v) ? JSON.stringify(v) : v)}`,
          )
          .join(",");
        r = await c.query(`update ${t} set ${set}${filters(q, args)}${ret ? ` returning ${cols}` : ""}`, args);
      } else if (method === "DELETE")
        r = await c.query(`delete from ${t}${filters(q, args)}${ret ? ` returning ${cols}` : ""}`, args);
      const h =
        total === undefined ? {} : { "content-range": `${r.rows.length ? `0-${r.rows.length - 1}` : "*"}/${total}` };
      if (single)
        return r.rows.length === 1
          ? { body: r.rows[0], headers: h }
          : {
              status: 406,
              body: {
                code: "PGRST116",
                message: "Cannot coerce the result to a single JSON object",
                details: `The result contains ${r.rows.length} rows`,
              },
            };
      return {
        body: method === "GET" || ret ? r.rows : undefined,
        status: method === "GET" ? 200 : ret ? 200 : 204,
        headers: h,
      };
    });
  }
  async function storage(method, url, raw, claims, headers) {
    const m = url.pathname.match(/^\/storage\/v1\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/);
    if (!m) return { status: 404, body: { message: "not found" } };
    const [, bucket, name] = m.map(decodeURIComponent),
      file = path.join(files, bucket, name.replace(/\//g, "_"));
    if (method === "POST") {
      const [b] = await admin("select * from storage.buckets where id=$1", [bucket]);
      if (raw.length > b.file_size_limit || !b.allowed_mime_types.includes(headers["content-type"]))
        return { status: 400, body: { message: "invalid file" } };
      await as(claims, (c) =>
        c.query("insert into storage.objects (bucket_id,name,owner) values ($1,$2,$3)", [bucket, name, claims.sub]),
      );
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, raw);
      return { body: { Key: `${bucket}/${name}`, Id: randomUUID() } };
    }
    const r = await as(claims, (c) =>
      c.query("select 1 from storage.objects where bucket_id=$1 and name=$2", [bucket, name]),
    );
    return r.rowCount
      ? { raw: readFileSync(file) }
      : { status: 400, body: { statusCode: "404", error: "not_found", message: "Object not found" } };
  }
  const srv = createServer((req, res) => {
    const parts = [];
    req.on("data", (d) => parts.push(d));
    req.on("end", async () => {
      const url = new URL(req.url, `http://127.0.0.1:${port}`),
        raw = Buffer.concat(parts);
      let out;
      try {
        if (url.pathname === "/__test/mail") out = { body: mail };
        else if (url.pathname === "/__test/sql") out = { body: await admin(raw.toString()) };
        else {
          const claims = verify(req.headers.authorization?.replace(/^Bearer /, "")) ?? { role: "anon" };
          const json = () => (raw.length ? JSON.parse(raw) : {});
          out = url.pathname.startsWith("/auth/")
            ? await auth(req.method, url, json(), claims)
            : url.pathname.startsWith("/rest/")
              ? await rest(req.method, url, raw.length ? json() : null, claims, req.headers)
              : await storage(req.method, url, raw, claims, req.headers);
        }
      } catch (e) {
        if (!e.code) console.error("[stand-in]", req.method, req.url, e);
        out = {
          status: e.code === "42501" ? 403 : e.code === "23505" ? 409 : 400,
          body: { code: e.code ?? "XX000", message: e.message, hint: e.hint ?? null, details: e.detail ?? null },
        };
      }
      res.writeHead(out.status ?? 200, {
        "content-type": out.raw ? "application/octet-stream" : "application/json",
        "access-control-allow-origin": "*",
        ...(out.headers ?? {}),
      });
      res.end(out.raw ?? (out.body === undefined ? "" : JSON.stringify(out.body)));
    });
  });
  await new Promise((r) => srv.listen(port, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${port}`,
    admin,
    stop: async () => {
      srv.close();
      await pool.end();
      await db.stop();
    },
  };
}
if (process.argv[1]?.endsWith("supabase-standin.mjs"))
  startStandin().then((s) => {
    console.log(`stand-in on ${s.url}`);
    for (const x of ["SIGINT", "SIGTERM"]) process.on(x, () => s.stop().then(() => process.exit(0)));
  });
