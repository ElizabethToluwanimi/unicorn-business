import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { answerPlan, numbersAreVerified, planQuestion, type Source } from "@/lib/ask/engine";
import { gemini, openai, readJson } from "@/lib/ai/provider";
import { businessHealth } from "@/lib/health";
import { autoMap, mapRows, parseDate, type Options } from "@/lib/sheets/import";
import { readSpreadsheet } from "@/lib/sheets/read-file";
import { buildCsv, buildWorkbook, type ExportData } from "@/lib/sheets/export";
import type { Summary } from "@/lib/types";

const T = "2026-12-16";
const sum = (o: Partial<Summary> = {}): Summary => ({
  from: "2026-12-01",
  to: T,
  revenue: 2400000,
  gross_sales: 2400000,
  refunds: 0,
  tax_collected: 0,
  cogs: 1570000,
  uncosted_revenue: 0,
  gross_profit: 830000,
  profit_complete: true,
  operating_expenses: 200000,
  operating_result: 630000,
  other_income: 0,
  cash_in: 2000000,
  cash_out: 900000,
  net_cash: 1100000,
  cash_from_customers: 2000000,
  stock_purchases: 700000,
  sale_count: 40,
  transaction_count: 60,
  receivables: 180000,
  overdue: 60000,
  debtors: 2,
  overdue_customers: 1,
  inventory_value: 500000,
  products_missing_cost: 0,
  low_stock_count: 1,
  payables: 0,
  ...o,
});
const names = { products: ["Dress", "Ankara Bag"], customers: ["Sarah", "Mama Tobi"] };

describe("Ask My Business", () => {
  it("understands every question in the brief", () => {
    const cases: [string, string][] = [
      ["How much did I sell this month?", "sales"],
      ["How much did I spend on transport?", "expense_category"],
      ["Who owes me money?", "debts"],
      ["Which product sells the most?", "top_products"],
      ["Which product gives me the highest gross profit?", "top_profit"],
      ["Why did my expenses increase?", "expense_change"],
      ["How did my business perform this month?", "performance"],
      ["Which customers haven't purchased recently?", "inactive_customers"],
      ["What are my biggest expenses?", "expenses"],
      ["How much stock do I currently have?", "stock"],
      ["How much did I make last week?", "performance"],
      ["Which products should I consider restocking?", "restock"],
      ["How much does Sarah owe me?", "customer"],
      ["How many dresses are left?", "stock"],
    ];
    expect(cases.map(([q]) => planQuestion(q, names, T)?.intent)).toEqual(cases.map(([, i]) => i));
    expect(planQuestion("How much did I make last week?", names, T)!.period).toMatchObject({
      from: "2026-12-07",
      to: "2026-12-13",
    });
    expect(planQuestion("sales in september", names, T)!.period).toMatchObject({
      from: "2026-09-01",
      to: "2026-09-30",
    });
    expect(planQuestion("What is the capital of France?", names, T)).toBeNull();
  });
  const src: Source = {
    currency: "NGN",
    today: T,
    summary: async (p) => (p.to === T ? sum() : sum({ revenue: 1200000 })),
    products: async () => [
      { product_id: "1", name: "Dress", category: "Wear", quantity: 12, revenue: 360000, gross_profit: 144000 },
      { product_id: null, name: "Wrap", category: "", quantity: 30, revenue: 9000, gross_profit: null },
    ],
    expenses: async (p) =>
      p.to === T
        ? [
            { category: "Transport", amount: 120000, count: 8 },
            { category: "Rent", amount: 80000, count: 1 },
          ]
        : [{ category: "Transport", amount: 50000, count: 4 }],
    debts: async () => [],
    customers: async () => [],
    stock: async () => [],
  };
  it("answers from the figures, names the period and separates cash from sales", async () => {
    const a = await answerPlan(planQuestion("How did my business perform this month?", names, T)!, src);
    expect(a.text).toContain("₦2,400,000");
    expect(a.text).toContain("₦1,570,000");
    expect(a.text).toContain("₦830,000");
    expect(a.text).toContain("This month (1 Dec 2026 to 16 Dec 2026)");
    expect(a.text).toContain("Transport");
    const s = await answerPlan(planQuestion("sales this month", names, T)!, src);
    expect(s.text).toMatch(/100% more/);
    expect(s.text).toContain("actually received");
    const e = await answerPlan(planQuestion("Why did my expenses increase?", names, T)!, src);
    expect(e.text).toContain("Rent (₦0 to ₦80,000)");
    expect(e.notes.join()).toContain("do not say why");
    const p = await answerPlan(planQuestion("most profitable product", names, T)!, src);
    expect(p.notes[0]).toContain("Wrap");
  });
  it("throws away an AI rewrite that contains any new number", async () => {
    const a = await answerPlan(planQuestion("sales this month", names, T)!, src);
    expect(numbersAreVerified("You sold ₦2,400,000 this month, 100% more than before.", a)).toBe(true);
    expect(numbersAreVerified("You sold ₦2,400,000, so expect ₦3,000,000 next month.", a)).toBe(false);
    expect(numbersAreVerified("You sold about 2.4 million.", a)).toBe(false);
  });
});

it("health rules explain themselves", () => {
  const h = businessHealth(
    sum({ revenue: 60, overdue: 180000, overdue_customers: 3 }),
    sum({ revenue: 100, operating_expenses: 0 }),
    { active: 3, repeat: 0, inactive: 0 },
    "NGN",
    "last month",
  );
  const by = Object.fromEntries(h.map((x) => [x.key, x]));
  expect(by.sales).toMatchObject({ status: "critical" });
  expect(by.expenses.status).toBe("unknown");
  expect(by.debt.reason).toBe("₦180,000 in recorded balances is overdue, from 3 customers.");
  expect(by.customers.status).toBe("unknown");
});

describe("spreadsheet import", () => {
  const headers = ["Date", "Customer Name", "Item", "Qty", "Total", "Amount Paid"];
  const opt = (o: Partial<Options> = {}): Options => ({
    kind: "sale",
    mapping: autoMap(headers, o.kind ?? "sale"),
    dateOrder: "dmy",
    assumePaid: false,
    today: T,
    ...o,
  });
  it("maps common headings by itself", () =>
    expect(autoMap(headers, "sale")).toEqual({ date: 0, paid: 5, quantity: 3, amount: 4, customer: 1, product: 2 }));
  it("converts good rows and explains bad ones", () => {
    const r = mapRows(
      headers,
      [
        ["12/9/2026", "Sarah", "Dress", "2", "60,000", "40k"],
        ["", "", "", "", "", ""],
        ["31/2/2026", "", "Dress", "x", "", "5"],
        ["1/9/2026", "", "Bag", "1", "5000", "1000"],
        ["1/9/2026", "", "Bag", "1", "5000", ""],
      ],
      opt(),
    );
    expect(r[0]).toMatchObject({
      row_number: 2,
      error: null,
      record: {
        date: "2026-09-12",
        customer_name: "Sarah",
        amount_paid: 40000,
        items: [{ quantity: 2, unit_price: 30000, line_total: 60000 }],
      },
    });
    expect(r[1]).toMatchObject({ row_number: 4 });
    expect(r[1].error).toContain('Date "31/2/2026" could not be read.');
    expect(r[1].error).toContain('Quantity "x" is not a number.');
    expect(r[2].error).toBe("This sale has a balance but no customer.");
    expect(r[3].error).toBe("Nothing says how much was paid.");
    expect(mapRows(headers, [["1/9/2026", "", "Bag", "1", "5000", ""]], opt({ assumePaid: true }))[0].error).toBeNull();
  });
  it("reads dates in the order the owner chose", () =>
    expect([
      parseDate("5/9/2026", "dmy"),
      parseDate("5/9/2026", "mdy"),
      parseDate("46000", "dmy"),
      parseDate("12 Sept 2026", "dmy"),
      parseDate("soon", "dmy"),
    ]).toEqual(["2026-09-05", "2026-05-09", "2025-12-09", "2026-09-12", null]));
  it("sorts mixed sheets by their type column", () => {
    const h = ["Type", "Date", "Details", "Amount", "Category"];
    const r = mapRows(
      h,
      [
        ["Expense", "1/12/2026", "Bus to market", "3000", "Transport"],
        ["Loan", "1/12/2026", "x", "1", ""],
      ],
      opt({ kind: "mixed", mapping: autoMap(h, "mixed") }),
    );
    expect(r[0]).toMatchObject({ kind: "expense", error: null, record: { category: "Transport", amount: 3000 } });
    expect(r[1].error).toContain('"Loan" is not a transaction type');
  });
  it("opens real xlsx and csv files, and refuses fakes", async () => {
    const wb = new ExcelJS.Workbook(),
      ws = wb.addWorksheet("Sept");
    ws.addRow(["My shop sales"]);
    ws.addRow(headers);
    ws.addRow([new Date("2026-09-12T00:00:00Z"), "Sarah", "Dress", 2, { formula: "D3*30000", result: 60000 }, 40000]);
    const [s] = await readSpreadsheet(Buffer.from(await wb.xlsx.writeBuffer()), "a.xlsx");
    expect(s.headers).toEqual(headers);
    expect(s.rows[0]).toEqual(["2026-09-12", "Sarah", "Dress", "2", "60000", "40000"]);
    expect((await readSpreadsheet(Buffer.from('﻿Date,Item\n1/2/2026,"Bag, red"\n'), "a.csv"))[0].rows[0]).toEqual([
      "1/2/2026",
      "Bag, red",
    ]);
    await expect(readSpreadsheet(Buffer.from("<html>"), "a.xlsx")).rejects.toThrow(/not a valid/);
    await expect(readSpreadsheet(Buffer.from("x"), "a.exe")).rejects.toThrow(/Choose an/);
  });
});

describe("export", () => {
  const line = {
    date: "2026-12-01",
    txn_no: "TX-1",
    customer: "=HYPERLINK(1)",
    quantity: 1,
    unit_price: 100,
    total: 100,
    returned: 0,
    sale_total: 300,
    amount_paid: 250,
    credited: 0,
    outstanding: 50,
    charges: 100,
  };
  const d: ExportData = {
    business: { name: "Ada's Shop", currency: "NGN" },
    summary: sum({ revenue: 300 }),
    sales: [
      { ...line, product: "A", position: 1 },
      { ...line, product: "B", position: 2 },
    ],
    expenses: [],
    customers: [],
    inventory: [],
    suppliers: [],
  };
  it("has the six sheets, currency formats, working totals and no double-counted payments", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildWorkbook(d)) as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "Business summary",
      "Sales",
      "Expenses",
      "Customers",
      "Inventory",
      "Suppliers",
    ]);
    const s = wb.getWorksheet("Sales")!;
    expect(s.getCell("F2").numFmt).toContain("₦");
    expect(s.getCell("A2").value).toEqual(new Date("2026-12-01"));
    expect(s.getCell("J4").value).toEqual({ formula: "SUBTOTAL(109,J2:J3)", result: 250 });
    expect(s.getCell("J3").value).toBeNull();
    expect(s.autoFilter).toBeTruthy();
    expect(wb.getWorksheet("Business summary")!.getCell("A1").value).toBe("Ada's Shop");
  });
  it("CSV cannot smuggle in a formula", () => {
    const c = buildCsv(d, "sales");
    expect(c).toContain(",'=HYPERLINK(1),");
    expect(c.split("\r\n")).toHaveLength(4);
  });
});

describe("AI providers", () => {
  let base = "",
    seen: { url: string; body: string; headers: Record<string, unknown> }[] = [],
    fail = 0;
  const srv = createServer((q, r) => {
    let b = "";
    q.on("data", (c) => (b += c));
    q.on("end", () => {
      seen.push({ url: q.url!, body: b, headers: q.headers });
      if (fail-- > 0) {
        r.statusCode = 503;
        return r.end("busy");
      }
      r.setHeader("content-type", "application/json");
      r.end(
        JSON.stringify(
          q.url!.includes("generateContent")
            ? {
                candidates: [{ content: { parts: [{ text: "thinking", thought: true }, { text: '{"a":1}' }] } }],
                usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 },
              }
            : {
                output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: "hi" }] }],
                usage: { input_tokens: 3, output_tokens: 1 },
              },
        ),
      );
    });
  });
  beforeAll(async () => {
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    srv.close();
  });
  it("send the image and read the reply, retrying once when busy", async () => {
    fail = 1;
    const g = await gemini("k", "m", base).generate({
      system: "s",
      prompt: "p",
      json: true,
      files: [{ mime: "image/jpeg", base64: "QUJD" }],
    });
    expect(g).toMatchObject({ text: '{"a":1}', inputTokens: 5 });
    expect(seen).toHaveLength(2);
    expect(seen[1].body).toContain("QUJD");
    expect(seen[1].headers["x-goog-api-key"]).toBe("k");
    seen = [];
    const o = await openai("k", "m", base).generate({
      system: "s",
      prompt: "p",
      files: [{ mime: "application/pdf", base64: "QQ==" }],
    });
    expect(o).toMatchObject({ text: "hi", outputTokens: 1 });
    expect(seen[0].body).toContain("input_file");
    fail = 2;
    await expect(openai("k", "m", base).generate({ system: "s", prompt: "p" })).rejects.toThrow(/503/);
  });
  it("reads JSON wrapped in text", () => {
    expect(readJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(readJson('Here: {"a":1} ok')).toEqual({ a: 1 });
    expect(() => readJson("sorry")).toThrow();
  });
});
