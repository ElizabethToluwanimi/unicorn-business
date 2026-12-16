import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { admin, as, newShop, newUser, pool } from "./helpers";
afterAll(() => pool.end());

describe("business isolation", () => {
  it("every public table has row-level security on", async () => {
    expect(await admin("select tablename from pg_tables where schemaname='public' and not rowsecurity")).toEqual([]);
  });

  it("another owner sees none of my rows in any table or view", async () => {
    const a = await newShop("A"),
      b = await newShop("B");
    const p = await a.product({ name: "Secret", cost_price: 1, selling_price: 2, opening_stock: 5 });
    const t = await a.rec("sale", {
      customer_name: "Private Person",
      items: [{ product_id: p, quantity: 1, unit_price: 2 }],
    });
    const rel = await admin(
      "select c.table_name n from information_schema.columns c join information_schema.role_table_grants g on g.table_name=c.table_name and g.table_schema='public' and g.grantee='authenticated' and g.privilege_type='SELECT' where c.table_schema='public' and c.column_name='business_id' group by 1",
    );
    expect(rel.length).toBeGreaterThan(25);
    for (const { n } of rel) expect(await as(b.user, `select 1 from ${n} where business_id=$1`, [a.b]), n).toEqual([]);
    expect(await as(b.user, "select 1 from businesses where id=$1", [a.b])).toEqual([]);
    for (const q of [
      "report_summary($1,current_date,current_date)",
      "report_series($1,current_date,current_date)",
      "report_products($1,current_date,current_date)",
      "report_expenses($1,current_date,current_date)",
      "report_stock($1,current_date,current_date)",
      "export_data($1,current_date,current_date)",
      "search_transactions($1)",
      "refresh_alerts($1)",
      "get_usage($1)",
      "consume_usage($1,'scans')",
      "record_transaction($1,'expense','{\"amount\":1}')",
      'save_product($1,\'{"name":"x"}\')',
      "commit_import($1,'{\"rows\":[{}]}')",
      "save_quotation($1,'{}')",
      "save_invoice($1,'{}')",
      `void_transaction($1,'${t.id}','x')`,
      `archive_record($1,'products','${p}')`,
    ])
      await expect(as(b.user, `select ${q}`, [a.b]), q).rejects.toThrow(/do not have access/);
  });

  it("my business cannot point at another business's customer, product or sale", async () => {
    const a = await newShop("A"),
      b = await newShop("B");
    const p = await a.product({ name: "X", cost_price: 1, opening_stock: 5 });
    const c = await a.customer("C");
    await expect(
      b.rec("sale", { items: [{ product_id: p, quantity: 1, unit_price: 1 }], amount_paid: 1 }),
    ).rejects.toThrow(/not found/);
    await expect(
      b.rec("sale", { customer_id: c, items: [{ description: "y", quantity: 1, unit_price: 1 }] }),
    ).rejects.toThrow(/not found/);
    const t = await a.rec("expense", { amount: 5 });
    await expect(b.void(t.id)).rejects.toThrow(/not found/);
    await expect(b.rec("expense", { corrects_id: t.id, amount: 5 })).rejects.toThrow(/not found/);
    await expect(as(b.user, "insert into customers (business_id,name) values ($1,'x')", [a.b])).rejects.toThrow(
      /row-level security/,
    );
    await expect(
      admin(
        "insert into sale_items (business_id,sale_id,product_id,position,description,quantity,unit_price,line_total,net_amount) select $1,id,$2,9,'x',1,1,1,1 from sales limit 1",
        [b.b, p],
      ),
    ).rejects.toThrow();
  });

  it("owners cannot edit financial rows, stock or audit history directly", async () => {
    const s = await newShop();
    const p = await s.product({ name: "X", cost_price: 1, opening_stock: 5 });
    await s.rec("expense", { amount: 5 });
    for (const q of [
      "update transactions set amount=0",
      "delete from expenses",
      "update payments set amount=1",
      "update sales set credited=0",
      "update products set stock_qty=99",
      "delete from audit_logs",
      "update audit_logs set reason='x'",
      "insert into audit_logs (action,entity) values ('a','b')",
      "delete from inventory_movements",
      "update subscriptions set plan_code='business'",
      "update usage_counters set used=0",
      "update plans set price_kobo=0",
      "select * from webhook_events",
      "select * from system_errors",
      "select * from document_counters",
      "insert into platform_admins select auth.uid()",
      "update profiles set suspended_at=null",
      "update businesses set owner_id=auth.uid()",
      "insert into business_members select id, auth.uid(),'owner' from businesses",
    ])
      await expect(as(s.user, q), q).rejects.toThrow(/permission denied/);
    await expect(admin("update inventory_movements set qty_delta=1 where product_id=$1", [p])).rejects.toThrow(
      /cannot be changed/,
    );
    await expect(as(s.user, "select apply_paystack_event('x','charge.success','{}')")).rejects.toThrow(
      /permission denied/,
    );
    await expect(as(s.user, "select private.post_expense($1,'{\"amount\":1}')", [s.b])).rejects.toThrow(
      /permission denied/,
    );
  });

  it("signed-out visitors get nothing", async () => {
    for (const q of [
      "select * from businesses",
      "select * from customers",
      "select * from profiles",
      'select create_business(\'{"name":"x"}\')',
    ])
      await expect(as(null, q), q).rejects.toThrow(/permission denied/);
  });

  it("files are stored and read only inside the owner's folder", async () => {
    const a = await newShop(),
      b = await newShop();
    const put = (u: string, path: string) =>
      as(u, "insert into storage.objects (bucket_id,name) values ('documents',$1)", [path]);
    await put(a.user, `${a.b}/page.jpg`);
    await expect(put(b.user, `${a.b}/evil.jpg`)).rejects.toThrow(/row-level security/);
    expect(await as(b.user, "select * from storage.objects")).toEqual([]);
    expect(await as(a.user, "delete from storage.objects returning 1")).toEqual([]);
  });
});

describe("roles", () => {
  it("staff can record but not void, correct, adjust stock or edit prices; suspended users lose access", async () => {
    const s = await newShop();
    const staff = await newUser("Staff");
    const p = await s.product({ name: "X", cost_price: 1, opening_stock: 5 });
    await admin("insert into business_members values ($1,$2,'staff')", [s.b, staff]);
    const rec = (k: string, x: object) => as(staff, "select record_transaction($1,$2,$3) r", [s.b, k, x]);
    const [{ r }] = await rec("expense", { amount: 100 });
    await expect(as(staff, "select void_transaction($1,$2,'x')", [s.b, r.id])).rejects.toThrow(/Only the owner/);
    await expect(rec("expense", { amount: 1, corrects_id: r.id })).rejects.toThrow(/Only the owner/);
    await expect(rec("stock_adjustment", { product_id: p, change: -1, reason: "x" })).rejects.toThrow(/Only the owner/);
    await expect(as(staff, "select save_product($1,$2)", [s.b, { id: p, name: "X", cost_price: 0 }])).rejects.toThrow(
      /Only the owner/,
    );
    expect(await as(staff, "update businesses set name='Mine' returning 1")).toEqual([]);
    await admin("update profiles set suspended_at=now() where id=$1", [staff]);
    await expect(rec("expense", { amount: 100 })).rejects.toThrow(/do not have access/);
    expect(await as(staff, "select * from transactions")).toEqual([]);
  });

  it("platform administrators see accounts and usage but not business records", async () => {
    const s = await newShop("Hidden Figures");
    await s.rec("sale", {
      customer_name: "Private Person",
      items: [{ description: "Gold", quantity: 1, unit_price: 777777 }],
    });
    const boss = await newUser("Admin");
    await expect(as(boss, "select admin_overview()")).rejects.toThrow(/administrators/);
    await expect(as(boss, "select admin_action('save_plan','{\"code\":\"pro\"}')")).rejects.toThrow(/administrators/);
    await admin("insert into platform_admins values ($1)", [boss]);
    for (const t of ["sales", "customers", "transactions", "payments", "uploaded_documents", "businesses"])
      expect(await as(boss, `select * from ${t}`), t).toEqual([]);
    let seen = JSON.stringify(await as(boss, "select admin_overview() r"));
    for (const l of ["users", "businesses", "tickets", "errors", "payments", "plans", "settings", "audit"])
      seen += JSON.stringify(await as(boss, "select admin_list($1) r", [l]));
    expect(seen).toContain("Hidden Figures");
    expect(seen).not.toContain("777777");
    expect(seen).not.toContain("Private Person");
    await as(boss, "select admin_action('suspend_user',$1)", [{ id: s.user }]);
    await expect(s.rec("expense", { amount: 1 })).rejects.toThrow(/do not have access/);
    expect((await as(boss, "select admin_list('audit') r"))[0].r[0].action).toBe("suspend_user");
  });
});

describe("setup", () => {
  it("an account made before the database was set up can still create a business", async () => {
    const u = await newUser("Early Bird");
    await admin("delete from profiles where id=$1", [u]);
    await as(u, "select create_business($1)", [{ name: "Early Shop", category: "Fashion" }]);
    expect(await as(u, "select full_name, email from profiles")).toEqual([
      { full_name: "Early Bird", email: `${u}@example.test` },
    ]);
    expect(await as(u, "select name from businesses")).toEqual([{ name: "Early Shop" }]);
  });

  it("the setup check reports every file as done, and the repair file can be run again", async () => {
    const sql = (f: string) => readFileSync(`supabase/${f}`, "utf8");
    await admin(sql("migrations/20260101000005_repair_profiles.sql"));
    const rows = await admin(sql("check-setup.sql"));
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => r.status === "Done")).toBe(true);
  });

  it("the one-paste setup file matches the migrations", () => {
    execFileSync(process.execPath, [
      "-e",
      `import("./scripts/build-setup-sql.mjs").then((m) => { if (m.setupSql() !== require("node:fs").readFileSync("supabase/setup-all.sql", "utf8")) process.exit(1); })`,
    ]);
  });
});
