import pg from "pg";
import { randomUUID } from "node:crypto";
import { inject } from "vitest";
pg.types.setTypeParser(1700, Number);
pg.types.setTypeParser(1082, (v) => v);

declare module "vitest" {
  interface ProvidedContext {
    databaseUrl: string;
  }
}
export const pool = new pg.Pool({ connectionString: inject("databaseUrl"), max: 8 });
export const admin = async (sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows;

/** Runs SQL exactly as Supabase would for a signed-in user: role + JWT claims, RLS enforced. */
export async function as(user: string | null, sql: string, args: unknown[] = []) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('request.jwt.claims',$1,true)", [user ? JSON.stringify({ sub: user }) : ""]);
    await c.query(`set local role ${user ? "authenticated" : "anon"}`);
    const r = await c.query(sql, args);
    await c.query("commit");
    return r.rows;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}

export async function newUser(name = "Test Owner") {
  const id = randomUUID();
  await admin("insert into auth.users (id,email,raw_user_meta_data) values ($1,$2,$3)", [
    id,
    `${id}@example.test`,
    { full_name: name },
  ]);
  return id;
}

export async function newShop(name = "Test Shop") {
  const user = await newUser();
  const [{ id: b }] = await as(user, "select create_business($1) id", [{ name, category: "Fashion" }]);
  const today = (await admin("select (now() at time zone 'Africa/Lagos')::date d"))[0].d as string;
  const rec = async (kind: string, p: object) =>
    (await as(user, "select record_transaction($1,$2,$3) r", [b, kind, p]))[0].r as {
      id: string;
      txn_no: string;
      amount: number;
    };
  return {
    user,
    b: b as string,
    today,
    rec,
    product: async (p: object) => (await as(user, "select save_product($1,$2) id", [b, p]))[0].id as string,
    customer: async (n: string) =>
      (await as(user, "insert into customers (business_id,name) values ($1,$2) returning id", [b, n]))[0].id as string,
    void: (id: string, why = "mistake") => as(user, "select void_transaction($1,$2,$3)", [b, id, why]),
    summary: async (f = today, t = today) => (await as(user, "select report_summary($1,$2,$3) r", [b, f, t]))[0].r,
    stock: async (id: string) =>
      (await as(user, "select stock_qty, avg_cost from products where id=$1", [id]))[0] as {
        stock_qty: number;
        avg_cost: number | null;
      },
    sale: async (txn: string) => (await as(user, "select * from sales where transaction_id=$1", [txn]))[0],
    items: async (txn: string) =>
      as(
        user,
        "select i.* from sale_items i join sales s on s.id=i.sale_id where s.transaction_id=$1 order by position",
        [txn],
      ),
  };
}
export const day = (iso: string, n: number) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
