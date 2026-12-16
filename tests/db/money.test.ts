import { describe, expect, it } from "vitest";
import { admin, as, day, newShop, pool } from "./helpers";

const dress = { name: "Dress", cost_price: 18000, selling_price: 30000, opening_stock: 10, low_stock_threshold: 3 };

describe("sales", () => {
  it("cash sale updates revenue, cash, stock, cost and gross profit", async () => {
    const s = await newShop();
    const p = await s.product(dress);
    const t = await s.rec("sale", { items: [{ product_id: p, quantity: 2, unit_price: 30000 }], amount_paid: 60000 });
    expect(t.txn_no).toMatch(/^TX-\d{4}-00001$/);
    expect(await s.stock(p)).toEqual({ stock_qty: 8, avg_cost: 18000 });
    expect(await s.summary()).toMatchObject({
      revenue: 60000,
      cogs: 36000,
      gross_profit: 24000,
      profit_complete: true,
      cash_in: 60000,
      receivables: 0,
      inventory_value: 144000,
      transaction_count: 1,
    });
  });

  it("credit sale is revenue but not cash, and creates a debt", async () => {
    const s = await newShop();
    const p = await s.product(dress);
    const t = await s.rec("sale", {
      customer_name: "Sarah",
      items: [{ product_id: p, quantity: 2, unit_price: 30000 }],
      amount_paid: 40000,
      due_date: day(s.today, 7),
    });
    expect((await s.sale(t.id)).outstanding).toBe(20000);
    expect(await s.summary()).toMatchObject({
      revenue: 60000,
      cash_in: 40000,
      receivables: 20000,
      debtors: 1,
      overdue: 0,
    });
  });

  it("collecting a debt adds cash, never revenue; partial then full", async () => {
    const s = await newShop();
    const c = await s.customer("Sarah");
    const t = await s.rec("sale", {
      customer_id: c,
      items: [{ description: "Gown", quantity: 1, unit_price: 50000 }],
      amount_paid: 0,
    });
    await s.rec("customer_payment", { customer_id: c, amount: 20000 });
    expect(await s.summary()).toMatchObject({ revenue: 50000, cash_in: 20000, receivables: 30000 });
    await s.rec("customer_payment", { customer_id: c, amount: 30000, payment_method: "Bank transfer" });
    expect(await s.summary()).toMatchObject({ revenue: 50000, cash_in: 50000, receivables: 0 });
    expect((await s.sale(t.id)).amount_paid).toBe(50000);
    await expect(s.rec("customer_payment", { customer_id: c, amount: 1 })).rejects.toThrow(/no outstanding balance/);
  });

  it("payments settle the oldest debt first and cannot exceed what is owed", async () => {
    const s = await newShop();
    const c = await s.customer("Bola");
    const mk = (d: string) =>
      s.rec("sale", { date: d, customer_id: c, items: [{ description: "Bag", quantity: 1, unit_price: 10000 }] });
    const late = await mk(s.today),
      early = await mk(day(s.today, -5));
    await expect(s.rec("customer_payment", { customer_id: c, amount: 20001 })).rejects.toThrow(/cannot be more/);
    await s.rec("customer_payment", { customer_id: c, amount: 12000 });
    expect((await s.sale(early.id)).outstanding).toBe(0);
    expect((await s.sale(late.id)).outstanding).toBe(8000);
  });

  it("several products with a discount: item shares add up exactly", async () => {
    const s = await newShop();
    const a = await s.product({ ...dress, name: "A", cost_price: 100 }),
      b = await s.product({ ...dress, name: "B", cost_price: 50 });
    const t = await s.rec("sale", {
      items: [
        { product_id: a, quantity: 1, unit_price: 333.33 },
        { product_id: b, quantity: 1, unit_price: 333.33 },
        { description: "Wrap", quantity: 1, unit_price: 333.34 },
      ],
      discount: 100,
      amount_paid: 900,
    });
    const items = await s.items(t.id);
    expect(items.reduce((n, i) => n + i.net_amount * 100, 0)).toBeCloseTo(90000, 6);
    const r = await s.summary();
    expect(r.revenue).toBe(900);
    // "Wrap" has no known cost, so its revenue is kept out of profit and reported separately.
    expect(r.profit_complete).toBe(false);
    expect(r.uncosted_revenue).toBe(items[2].net_amount);
    expect(r.gross_profit).toBeCloseTo(900 - items[2].net_amount - 150, 2);
  });

  it("keeps a written total that has no exact unit price", async () => {
    const s = await newShop();
    const t = await s.rec("sale", {
      items: [{ description: "Soap", quantity: 3, unit_price: 3333.33, line_total: 10000 }],
      amount_paid: 10000,
    });
    expect(t.amount).toBe(10000);
  });

  it("rejects impossible sales", async () => {
    const s = await newShop();
    const p = await s.product(dress);
    const item = { product_id: p, quantity: 1, unit_price: 1000 };
    await expect(s.rec("sale", { items: [] })).rejects.toThrow(/at least one item/);
    await expect(s.rec("sale", { items: [{ ...item, quantity: 0 }] })).rejects.toThrow(/above zero/);
    await expect(s.rec("sale", { items: [{ ...item, quantity: -2 }], amount_paid: 0 })).rejects.toThrow(/above zero/);
    await expect(s.rec("sale", { items: [item], discount: 2000 })).rejects.toThrow(/discount/);
    await expect(s.rec("sale", { items: [item], amount_paid: 1001 })).rejects.toThrow(/more than the total/);
    await expect(s.rec("sale", { items: [item], amount_paid: 0 })).rejects.toThrow(/Choose a customer/);
    await expect(s.rec("sale", { date: day(s.today, 1), items: [item], amount_paid: 1000 })).rejects.toThrow(/future/);
    await expect(s.rec("sale", { items: [{ ...item, quantity: 11 }], amount_paid: 11000 })).rejects.toThrow(
      /Only 10 of Dress/,
    );
    expect((await s.stock(p)).stock_qty).toBe(10);
    expect((await s.summary()).transaction_count).toBe(0);
  });

  it("a double tap records one sale", async () => {
    const s = await newShop();
    const key = crypto.randomUUID();
    const p = { idempotency_key: key, items: [{ description: "Cap", quantity: 1, unit_price: 500 }], amount_paid: 500 };
    const [a, b] = await Promise.all([s.rec("sale", p), s.rec("sale", p)]);
    expect(a.id).toBe(b.id);
    expect((await s.summary()).revenue).toBe(500);
  });

  it("two sales at once cannot oversell the last item", async () => {
    const s = await newShop();
    const p = await s.product({ ...dress, opening_stock: 1 });
    const r = await Promise.allSettled(
      [1, 2, 3].map(() =>
        s.rec("sale", { items: [{ product_id: p, quantity: 1, unit_price: 30000 }], amount_paid: 30000 }),
      ),
    );
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((await s.stock(p)).stock_qty).toBe(0);
  });

  it("old balances are owed but are not revenue", async () => {
    const s = await newShop();
    await s.rec("debt", { customer_name: "Emeka", amount: 15000 });
    expect(await s.summary()).toMatchObject({ revenue: 0, receivables: 15000 });
  });
});

describe("refunds, voids and corrections", () => {
  it("refund on a part-paid sale clears debt first, then returns cash, and restocks", async () => {
    const s = await newShop();
    const p = await s.product(dress);
    const c = await s.customer("Sarah");
    const t = await s.rec("sale", {
      customer_id: c,
      items: [{ product_id: p, quantity: 2, unit_price: 30000 }],
      amount_paid: 40000,
    });
    const [it] = await s.items(t.id),
      sale = await s.sale(t.id);
    await s.rec("refund", {
      sale_id: sale.id,
      reason: "Wrong size",
      items: [{ sale_item_id: it.id, quantity: 1, restock: true }],
    });
    // 30,000 back: 20,000 cancels the debt, 10,000 returned in cash.
    expect(await s.summary()).toMatchObject({
      revenue: 30000,
      cogs: 18000,
      gross_profit: 12000,
      receivables: 0,
      cash_in: 40000,
      cash_out: 10000,
      net_cash: 30000,
    });
    expect(await s.stock(p)).toEqual({ stock_qty: 9, avg_cost: 18000 });
    await expect(
      s.rec("refund", { sale_id: sale.id, reason: "x", items: [{ sale_item_id: it.id, quantity: 2 }] }),
    ).rejects.toThrow(/Only 1/);
  });

  it("damaged returns do not go back on the shelf and the cost stays a loss", async () => {
    const s = await newShop();
    const p = await s.product(dress);
    const t = await s.rec("sale", { items: [{ product_id: p, quantity: 1, unit_price: 30000 }], amount_paid: 30000 });
    const [it] = await s.items(t.id);
    await s.rec("refund", {
      sale_id: (await s.sale(t.id)).id,
      reason: "Torn",
      items: [{ sale_item_id: it.id, quantity: 1, restock: false }],
    });
    expect((await s.stock(p)).stock_qty).toBe(9);
    expect(await s.summary()).toMatchObject({ revenue: 0, gross_profit: -18000 });
  });

  it("voiding a sale undoes everything but keeps the record and an audit entry", async () => {
    const s = await newShop();
    const p = await s.product(dress);
    const t = await s.rec("sale", {
      customer_name: "Ada",
      items: [{ product_id: p, quantity: 3, unit_price: 30000 }],
      amount_paid: 50000,
    });
    await s.void(t.id, "Entered twice");
    expect(await s.summary()).toMatchObject({
      revenue: 0,
      cogs: 0,
      cash_in: 0,
      receivables: 0,
      transaction_count: 0,
      inventory_value: 180000,
    });
    expect(await s.stock(p)).toEqual({ stock_qty: 10, avg_cost: 18000 });
    expect(
      await as(s.user, "select action, reason from audit_logs where entity_id=$1 and action='void'", [t.id]),
    ).toEqual([{ action: "void", reason: "Entered twice" }]);
    await expect(s.void(t.id)).rejects.toThrow(/already voided/);
  });

  it("a sale with later payments or a refund must be unwound in order", async () => {
    const s = await newShop();
    const c = await s.customer("Ada");
    const t = await s.rec("sale", { customer_id: c, items: [{ description: "Bag", quantity: 2, unit_price: 5000 }] });
    const pay = await s.rec("customer_payment", { customer_id: c, amount: 10000 });
    await expect(s.void(t.id)).rejects.toThrow(/Void those payments first/);
    const [it] = await s.items(t.id);
    const ref = await s.rec("refund", {
      sale_id: (await s.sale(t.id)).id,
      reason: "r",
      items: [{ sale_item_id: it.id, quantity: 1 }],
    });
    await expect(s.void(pay.id)).rejects.toThrow(/Void the refund first/);
    await s.void(ref.id);
    await s.void(pay.id);
    await s.void(t.id);
    expect(await s.summary()).toMatchObject({ revenue: 0, cash_in: 0, cash_out: 0, receivables: 0 });
  });

  it("correcting a sale replaces it in one step", async () => {
    const s = await newShop();
    const p = await s.product(dress);
    const t = await s.rec("sale", { items: [{ product_id: p, quantity: 5, unit_price: 30000 }], amount_paid: 150000 });
    const key = crypto.randomUUID();
    const fix = {
      corrects_id: t.id,
      idempotency_key: key,
      items: [{ product_id: p, quantity: 2, unit_price: 30000 }],
      amount_paid: 60000,
    };
    await s.rec("sale", fix);
    await s.rec("sale", fix);
    expect(await s.summary()).toMatchObject({ revenue: 60000, cash_in: 60000, transaction_count: 1 });
    expect((await s.stock(p)).stock_qty).toBe(8);
    // A correction that fails must leave the original untouched.
    const t2 = await s.rec("expense", { amount: 100, category: "Rent" });
    await expect(s.rec("expense", { corrects_id: t2.id, amount: -1 })).rejects.toThrow();
    expect((await s.summary()).operating_expenses).toBe(100);
  });

  it("writing off a debt is audited, costs profit and moves no cash", async () => {
    const s = await newShop();
    const t = await s.rec("sale", {
      customer_name: "Gone",
      items: [{ description: "Bag", quantity: 1, unit_price: 8000 }],
    });
    const sale = await s.sale(t.id);
    await expect(s.rec("debt_writeoff", { sale_id: sale.id })).rejects.toThrow(/reason/);
    const w = await s.rec("debt_writeoff", { sale_id: sale.id, reason: "Moved away" });
    expect(await s.summary()).toMatchObject({ revenue: 8000, receivables: 0, operating_expenses: 8000, cash_out: 0 });
    await s.void(w.id);
    expect(await s.summary()).toMatchObject({ receivables: 8000, operating_expenses: 0 });
  });
});

describe("inventory and weighted average cost", () => {
  it("averages purchases, freezes cost on sales, and a purchase is never an expense", async () => {
    const s = await newShop();
    const p = await s.product({ ...dress, cost_price: 100, opening_stock: 10 });
    await s.rec("stock_purchase", {
      supplier_name: "Balogun Textiles",
      items: [{ product_id: p, quantity: 30, unit_cost: 200 }],
      amount_paid: 1000,
    });
    expect(await s.stock(p)).toEqual({ stock_qty: 40, avg_cost: 175 }); // (10×100 + 30×200) / 40
    await s.rec("sale", { items: [{ product_id: p, quantity: 4, unit_price: 500 }], amount_paid: 2000 });
    expect(await s.summary()).toMatchObject({
      cogs: 700,
      gross_profit: 1300,
      operating_expenses: 0,
      stock_purchases: 6000,
      cash_out: 1000,
      payables: 5000,
      inventory_value: 6300,
    });
    await s.rec("supplier_payment", {
      supplier_id: (await as(s.user, "select id from suppliers"))[0].id,
      amount: 5000,
    });
    expect(await s.summary()).toMatchObject({ payables: 0, cash_out: 6000, operating_expenses: 0 });
  });

  it("voiding a purchase restores the earlier average, unless the goods are gone", async () => {
    const s = await newShop();
    const p = await s.product({ ...dress, cost_price: 100, opening_stock: 10 });
    const a = await s.rec("stock_purchase", { items: [{ product_id: p, quantity: 30, unit_cost: 200 }] });
    await s.void(a.id);
    expect(await s.stock(p)).toEqual({ stock_qty: 10, avg_cost: 100 });
    const b = await s.rec("stock_purchase", { items: [{ product_id: p, quantity: 5, unit_cost: 100 }] });
    await s.rec("sale", { items: [{ product_id: p, quantity: 14, unit_price: 500 }], amount_paid: 7000 });
    await expect(s.void(b.id)).rejects.toThrow(/in stock/);
  });

  it("adjustments need a reason and the ledger always equals the stock level", async () => {
    const s = await newShop();
    const p = await s.product(dress);
    await expect(s.rec("stock_adjustment", { product_id: p, new_quantity: 7 })).rejects.toThrow(/reason/);
    const a = await s.rec("stock_adjustment", { product_id: p, new_quantity: 7, reason: "Damaged" });
    await s.rec("sale", { items: [{ product_id: p, quantity: 2, unit_price: 30000 }], amount_paid: 60000 });
    await s.void(a.id);
    const [{ q }] = await as(s.user, "select sum(qty_delta) q from inventory_movements where product_id=$1", [p]);
    expect(q).toBe(8);
    expect((await s.stock(p)).stock_qty).toBe(8);
    const [{ r }] = await as(s.user, "select report_stock($1,$2,$2) r", [s.b, s.today]);
    expect(r[0]).toMatchObject({ opening: 10, sold: 2, adjusted: 0, closing: 8, current: 8, stock_value: 144000 });
  });

  it("services have no stock", async () => {
    const s = await newShop();
    const p = await s.product({ name: "Braiding", is_service: true, selling_price: 15000 });
    await s.rec("sale", { items: [{ product_id: p, quantity: 1, unit_price: 15000 }], amount_paid: 15000 });
    expect(await s.summary()).toMatchObject({
      revenue: 15000,
      gross_profit: 15000,
      profit_complete: true,
      inventory_value: 0,
    });
  });

  it("changing a cost price revalues stock but not past sales", async () => {
    const s = await newShop();
    const p = await s.product(dress);
    await s.rec("sale", { items: [{ product_id: p, quantity: 1, unit_price: 30000 }], amount_paid: 30000 });
    await as(s.user, "select save_product($1,$2)", [
      s.b,
      { id: p, name: "Dress", cost_price: 20000, selling_price: 30000 },
    ]);
    expect(await s.summary()).toMatchObject({ cogs: 18000, inventory_value: 180000 });
  });
});

describe("expenses, reports and periods", () => {
  it("operating result, other income and date filtering", async () => {
    const s = await newShop();
    const y = day(s.today, -1);
    await s.rec("expense", { amount: 3000, category: "Transport" });
    await s.rec("expense", { amount: 7000, category: "Rent", date: y });
    await s.rec("other_income", { amount: 2500, description: "Sold old shelf" });
    await s.rec("sale", {
      items: [{ description: "Fabric", quantity: 1, unit_price: 9000 }],
      amount_paid: 9000,
      date: y,
    });
    expect(await s.summary()).toMatchObject({
      operating_expenses: 3000,
      other_income: 2500,
      revenue: 0,
      cash_in: 2500,
    });
    expect(await s.summary(y, y)).toMatchObject({ operating_expenses: 7000, revenue: 9000 });
    await expect(s.rec("expense", { amount: 10, category: "Bribes" })).rejects.toThrow(/category/);
  });

  it("the chart series, product report and headline summary agree", async () => {
    const s = await newShop();
    const p = await s.product(dress);
    const y = day(s.today, -40);
    await s.rec("sale", {
      date: y,
      items: [
        { product_id: p, quantity: 2, unit_price: 30000 },
        { description: "Belt", quantity: 1, unit_price: 2000 },
      ],
      discount: 1001,
      charges: 1500,
      amount_paid: 62499,
    });
    const t = await s.rec("sale", {
      customer_name: "X",
      items: [{ product_id: p, quantity: 3, unit_price: 29999.99 }],
      amount_paid: 1,
    });
    const [it] = await s.items(t.id);
    await s.rec("refund", {
      sale_id: (await s.sale(t.id)).id,
      reason: "r",
      items: [{ sale_item_id: it.id, quantity: 1, restock: true }],
    });
    await s.rec("expense", { amount: 1234.56, category: "Other" });
    const sum = await s.summary(y, s.today);
    for (const bucket of ["day", "week", "month"]) {
      const [{ r }] = await as(s.user, "select report_series($1,$2,$3,$4) r", [s.b, y, s.today, bucket]);
      const tot = (k: string) => r.reduce((n: number, x: Record<string, number>) => n + x[k], 0);
      expect(tot("sales")).toBeCloseTo(sum.revenue, 2);
      expect(tot("gross_profit")).toBeCloseTo(sum.gross_profit, 2);
      expect(tot("expenses")).toBe(1234.56);
    }
    const [{ r }] = await as(s.user, "select report_products($1,$2,$3) r", [s.b, y, s.today]);
    expect(r.reduce((n: number, x: { revenue: number }) => n + x.revenue, 0) + 1500).toBeCloseTo(sum.revenue, 2); // delivery charge is not a product
    const [c] = await as(s.user, "select * from customer_balances where name='X'");
    expect(c.outstanding).toBeCloseTo(c.total_purchases - c.total_paid, 2);
  });
});

describe("quotations and invoices", () => {
  const doc = {
    customer_name: "Grace Events",
    items: [{ description: "Aso ebi sewing", quantity: 10, unit_price: 25000 }],
    discount: 10000,
    charges: 5000,
    tax_rate: 7.5,
  };
  it("calculates totals and never creates a sale until the invoice is issued, once", async () => {
    const s = await newShop();
    const [{ id: q }] = await as(s.user, "select save_quotation($1,$2) id", [s.b, doc]);
    const [row] = await as(s.user, "select * from quotations where id=$1", [q]);
    expect(row).toMatchObject({
      number: `QT-${s.today.slice(0, 4)}-0001`,
      subtotal: 250000,
      tax: 18375,
      total: 263375,
      status: "draft",
    });
    await expect(as(s.user, "select convert_quotation($1,$2)", [s.b, q])).rejects.toThrow(/accepted/);
    await as(s.user, "select set_quotation_status($1,$2,'accepted')", [s.b, q]);
    const [{ id: i1 }] = await as(s.user, "select convert_quotation($1,$2) id", [s.b, q]);
    const [{ id: i2 }] = await as(s.user, "select convert_quotation($1,$2) id", [s.b, q]);
    expect(i1).toBe(i2);
    expect((await s.summary()).revenue).toBe(0);
    await Promise.all([1, 2].map(() => as(s.user, "select issue_invoice($1,$2)", [s.b, i1])));
    expect(await s.summary()).toMatchObject({
      revenue: 245000,
      tax_collected: 18375,
      receivables: 263375,
      sale_count: 1,
      cash_in: 0,
    }); // VAT is owed but is not revenue
    const [inv] = await as(s.user, "select sale_id from invoices where id=$1", [i1]);
    await s.rec("customer_payment", { sale_id: inv.sale_id, amount: 63375 });
    expect(await s.summary()).toMatchObject({ revenue: 245000, receivables: 200000, cash_in: 63375 });
  });

  it("an invoice for a recorded sale adds nothing; voiding it keeps the sale", async () => {
    const s = await newShop();
    const t = await s.rec("sale", {
      customer_name: "Ada",
      items: [{ description: "Bag", quantity: 1, unit_price: 5000 }],
      amount_paid: 2000,
    });
    const [{ id }] = await as(s.user, "select invoice_from_sale($1,$2) id", [s.b, (await s.sale(t.id)).id]);
    expect(await s.summary()).toMatchObject({ revenue: 5000, sale_count: 1 });
    await expect(
      s.rec("sale", { corrects_id: t.id, items: [{ description: "Bag", quantity: 1, unit_price: 1 }], amount_paid: 1 }),
    ).rejects.toThrow(/invoice/);
    await as(s.user, "select void_invoice($1,$2,'typo')", [s.b, id]);
    expect((await s.summary()).revenue).toBe(5000);
  });

  it("numbers stay unique when many documents are created at once", async () => {
    const s = await newShop();
    await Promise.all(Array.from({ length: 12 }, () => as(s.user, "select save_quotation($1,$2)", [s.b, doc])));
    const rows = await as(s.user, "select number from quotations order by number");
    expect(new Set(rows.map((r) => r.number)).size).toBe(12);
    expect(rows[11].number).toMatch(/-0012$/);
  });
});

describe("scanning and importing", () => {
  const scan = async (s: Awaited<ReturnType<typeof newShop>>) => {
    const [d] = await as(
      s.user,
      "insert into uploaded_documents (business_id,kind,raw_text,status,created_by) values ($1,'note','x','review',$2) returning id",
      [s.b, s.user],
    );
    const [e] = await as(
      s.user,
      "insert into document_extractions (business_id,document_id,position,kind,data,confidence) values ($1,$2,1,'sale','{}',0.9) returning id",
      [s.b, d.id],
    );
    return e.id as string;
  };
  it("nothing is recorded until confirmed; confirming twice records once; duplicates are caught", async () => {
    const s = await newShop();
    const e = await scan(s);
    expect((await s.summary()).transaction_count).toBe(0);
    const p = {
      date: s.today,
      customer_name: "Sarah",
      items: [{ description: "Dress", quantity: 2, unit_price: 30000 }],
      amount_paid: 40000,
    };
    const confirm = (id: string, force = false) =>
      as(s.user, "select confirm_extraction($1,$2,'sale',$3,$4) r", [s.b, id, p, force]);
    await confirm(e);
    await confirm(e);
    expect(await s.summary()).toMatchObject({ revenue: 60000, receivables: 20000, transaction_count: 1 });
    const e2 = await scan(s);
    await expect(confirm(e2)).rejects.toThrow(/looks the same as TX/);
    await confirm(e2, true);
    expect((await s.summary()).revenue).toBe(120000);
    await expect(as(s.user, "update document_extractions set status='confirmed' where id=$1", [e])).rejects.toThrow(
      /permission denied/,
    );
  });

  it("imports good rows, explains bad ones and skips the same file next time", async () => {
    const s = await newShop();
    const p = await s.product(dress);
    const sale = {
      kind: "sale",
      record: { date: s.today, items: [{ description: "Dress", quantity: 1, unit_price: 30000 }], amount_paid: 30000 },
    };
    const rows = [
      sale,
      sale,
      { kind: "expense", record: { date: s.today, amount: 500, category: "Transport" } },
      { kind: "expense", record: { date: s.today, amount: -5 } },
      { kind: "sale", error: "No amount", record: {} },
    ];
    const go = async () =>
      (
        await as(s.user, "select commit_import($1,$2) r", [
          s.b,
          { file_name: "sales.csv", rows: rows.map((r, i) => ({ ...r, row_number: i + 2 })) },
        ])
      )[0].r;
    expect(await go()).toMatchObject({ imported: 3, duplicates: 0, failed: 2 });
    expect(await go()).toMatchObject({ imported: 0, duplicates: 3, failed: 2 });
    expect(await s.summary()).toMatchObject({ revenue: 60000, cogs: 36000, operating_expenses: 500 });
    expect((await s.stock(p)).stock_qty).toBe(10); // past records leave today's stock alone by default
    const failed = await as(
      s.user,
      "select row_number, error from import_rows where status='failed' order by created_at, row_number limit 2",
    );
    expect(failed).toEqual([
      { row_number: 5, error: "Enter an amount above zero." },
      { row_number: 6, error: "No amount" },
    ]);
  });
});

describe("alerts, limits and billing", () => {
  it("alerts are raised once, stay read, and clear themselves", async () => {
    const s = await newShop();
    const p = await s.product({ ...dress, opening_stock: 2 });
    await s.rec("sale", {
      date: day(s.today, -10),
      due_date: day(s.today, -3),
      customer_name: "Late",
      items: [{ description: "Bag", quantity: 1, unit_price: 18000 }],
    });
    const refresh = () => as(s.user, "select refresh_alerts($1) n", [s.b]);
    await refresh();
    await refresh();
    const live = () =>
      as(
        s.user,
        "select rule, title, body from notifications where resolved_at is null and rule in ('overdue','low_stock') order by rule",
      );
    expect(await live()).toEqual([
      { rule: "low_stock", title: "1 product is running low", body: "Dress" },
      { rule: "overdue", title: "1 customer has overdue payments", body: "₦18,000 is past its due date." },
    ]);
    await as(s.user, "update notifications set read_at=now()");
    await refresh();
    expect(
      (await as(s.user, "select 1 from notifications where read_at is null and rule in ('overdue','low_stock')"))
        .length,
    ).toBe(0);
    await s.rec("stock_purchase", { items: [{ product_id: p, quantity: 20, unit_cost: 100 }] });
    await refresh();
    expect((await live()).map((a) => a.rule)).toEqual(["overdue"]);
  });

  it("enforces plan limits and applies verified Paystack events once", async () => {
    const s = await newShop();
    const use = () => as(s.user, "select consume_usage($1,'scans') r", [s.b]);
    for (let i = 0; i < 10; i++) await use();
    await expect(use()).rejects.toThrow(/all 10 scans on the Free plan/);
    const ev = {
      reference: "ref-" + s.b,
      amount: 500000,
      currency: "NGN",
      metadata: { business_id: s.b, plan_code: "pro" },
      customer: { customer_code: "CUS_" + s.b },
    };
    const apply = async (id: string, e: string, d: object) =>
      (await admin("select apply_paystack_event($1,$2,$3) r", [id, e, d]))[0].r;
    const created = { subscription_code: "SUB_" + s.b, email_token: "t", customer: ev.customer };
    expect(await apply("s" + s.b, "subscription.create", created)).toBe("retry");
    expect(await apply("a" + s.b, "charge.success", { ...ev, amount: 100, reference: "low" + s.b })).toBe(
      "amount_mismatch",
    );
    expect(await apply("b" + s.b, "charge.success", ev)).toBe("applied");
    expect(await apply("b" + s.b, "charge.success", ev)).toBe("duplicate");
    expect(await apply("s" + s.b, "subscription.create", created)).toBe("applied");
    expect(await apply("c" + s.b, "charge.success", ev)).toBe("duplicate");
    await use();
    const [sub] = await admin(
      "select plan_code, status, current_period_end < now()+interval '32 days' one_month from subscriptions where business_id=$1",
      [s.b],
    );
    expect(sub).toEqual({ plan_code: "pro", status: "active", one_month: true });
    expect(await apply("d" + s.b, "invoice.payment_failed", { customer: ev.customer })).toBe("applied");
    await admin("update subscriptions set current_period_end=now()-interval '1 day' where business_id=$1", [s.b]);
    expect((await as(s.user, "select get_usage($1) r", [s.b]))[0].r.plan).toBe("free");
  });
});
import { afterAll } from "vitest";
afterAll(() => pool.end());
