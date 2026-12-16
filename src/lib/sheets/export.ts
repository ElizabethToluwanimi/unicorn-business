import ExcelJS from "exceljs";
import type { StockRow, Summary } from "../types";
import { date, symbol } from "../format";

export type ExportData = {
  business: { name: string; currency: string };
  summary: Summary;
  sales: {
    date: string;
    txn_no: string;
    customer: string | null;
    product: string;
    quantity: number;
    unit_price: number;
    total: number;
    returned: number;
    position: number;
    sale_total: number;
    amount_paid: number;
    credited: number;
    outstanding: number;
    charges: number;
  }[];
  expenses: {
    date: string;
    txn_no: string;
    category: string;
    description: string | null;
    amount: number;
    payment_method: string;
  }[];
  customers: {
    name: string;
    phone: string | null;
    total_purchases: number;
    total_paid: number;
    outstanding: number;
    last_purchase: string | null;
  }[];
  inventory: StockRow[];
  suppliers: {
    name: string;
    phone: string | null;
    purchase_count: number;
    total_purchases: number;
    total_paid: number;
    outstanding: number;
    last_purchase: string | null;
  }[];
};
type Kind = "text" | "date" | "money" | "qty";
type Col = { title: string; width: number; kind: Kind; total?: boolean };
type Cell = string | number | null;
export type SheetKey = "sales" | "expenses" | "customers" | "inventory" | "suppliers";
export const SHEETS: Record<SheetKey, string> = {
  sales: "Sales",
  expenses: "Expenses",
  customers: "Customers",
  inventory: "Inventory",
  suppliers: "Suppliers",
};

/** Columns and rows, shared by the Excel and CSV versions so they can never disagree. */
export function table(key: SheetKey, d: ExportData): { cols: Col[]; rows: Cell[][] } {
  const t = (title: string, width = 18): Col => ({ title, width, kind: "text" }),
    m = (title: string, total = true): Col => ({ title, width: 17, kind: "money", total }),
    q = (title: string, total = false): Col => ({ title, width: 13, kind: "qty", total }),
    dt = (title: string): Col => ({ title, width: 13, kind: "date" });
  switch (key) {
    // Payment belongs to the whole sale, so it appears once, on the sale's first line. That keeps the column totals right.
    case "sales":
      return {
        cols: [
          dt("Date"),
          t("Transaction ID", 17),
          t("Customer", 24),
          t("Product", 28),
          q("Quantity"),
          m("Unit price", false),
          m("Line total"),
          q("Returned"),
          m("Delivery and other charges"),
          m("Amount paid"),
          m("Outstanding balance"),
        ],
        rows: d.sales.map((s) => {
          const first = s.position === 1;
          return [
            s.date,
            s.txn_no,
            s.customer ?? "Walk-in customer",
            s.product,
            s.quantity,
            s.unit_price,
            s.total,
            s.returned,
            first ? s.charges : null,
            first ? s.amount_paid : null,
            first ? s.outstanding : null,
          ];
        }),
      };
    case "expenses":
      return {
        cols: [
          dt("Date"),
          t("Transaction ID", 17),
          t("Category"),
          t("Description", 36),
          m("Amount"),
          t("Payment method"),
        ],
        rows: d.expenses.map((e) => [e.date, e.txn_no, e.category, e.description ?? "", e.amount, e.payment_method]),
      };
    case "customers":
      return {
        cols: [
          t("Customer name", 26),
          t("Phone"),
          m("Total purchases"),
          m("Amount paid"),
          m("Outstanding balance"),
          dt("Last purchase"),
        ],
        rows: d.customers.map((c) => [
          c.name,
          c.phone ?? "",
          c.total_purchases,
          c.total_paid,
          c.outstanding,
          c.last_purchase,
        ]),
      };
    case "inventory":
      return {
        cols: [
          t("Product", 28),
          t("Code", 14),
          q("Opening stock"),
          q("Purchased"),
          q("Units sold"),
          q("Returned"),
          q("Adjusted"),
          q("Closing stock"),
          q("Current stock"),
          m("Cost price (average)", false),
          m("Selling price", false),
          m("Stock value"),
        ],
        rows: d.inventory.map((i) => [
          i.name,
          i.sku ?? "",
          i.opening,
          i.purchased,
          i.sold,
          i.returned,
          i.adjusted,
          i.closing,
          i.current,
          i.cost_price,
          i.selling_price,
          i.stock_value,
        ]),
      };
    case "suppliers":
      return {
        cols: [
          t("Supplier", 26),
          t("Phone"),
          q("Purchases made"),
          m("Total purchases"),
          m("Amount paid"),
          m("Outstanding balance"),
          dt("Last purchase"),
        ],
        rows: d.suppliers.map((s) => [
          s.name,
          s.phone ?? "",
          s.purchase_count,
          s.total_purchases,
          s.total_paid,
          s.outstanding,
          s.last_purchase,
        ]),
      };
  }
}
const excelDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const NAVY = "FF12284C",
  LINE = "FFDCE2EA";

export async function buildWorkbook(d: ExportData, only?: SheetKey): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "BizMind";
  wb.created = new Date();
  const sym = symbol(d.business.currency).trim(),
    moneyFmt = `"${sym}"#,##0.00;[Red]-"${sym}"#,##0.00`;
  const s = d.summary;
  if (!only) {
    const ws = wb.addWorksheet("Business summary", { views: [{ showGridLines: false }] });
    ws.columns = [{ width: 38 }, { width: 24 }, { width: 62 }];
    ws.addRow([d.business.name]).font = { size: 18, bold: true, color: { argb: NAVY } };
    ws.addRow([`Business summary, ${date(s.from)} to ${date(s.to)}`]).font = { color: { argb: "FF52607A" } };
    ws.addRow([]);
    const line = (label: string, v: number, note = "", fmt = moneyFmt) => {
      const r = ws.addRow([label, v, note]);
      r.getCell(2).numFmt = fmt;
      r.getCell(2).font = { bold: true };
      r.getCell(2).alignment = { horizontal: "right" };
      r.getCell(3).font = { color: { argb: "FF52607A" } };
      r.getCell(3).alignment = { wrapText: true, vertical: "top", indent: 1 };
      r.eachCell((c) => {
        c.border = { bottom: { style: "thin", color: { argb: LINE } } };
      });
      return r.number;
    };
    const head = (x: string) => {
      ws.addRow([]);
      const r = ws.addRow([x]);
      r.font = { bold: true, size: 12, color: { argb: NAVY } };
    };
    head("This period");
    line(
      "Total sales",
      s.revenue,
      s.refunds
        ? `After ${sym}${s.refunds.toLocaleString("en-NG")} of refunds. Credit sales are included.`
        : "Credit sales are included, whether or not they have been paid.",
    );
    line("Cost of goods sold", s.cogs, "What the goods you sold cost you, at weighted average cost.");
    const gp = line(
      "Estimated gross profit",
      s.gross_profit,
      s.profit_complete
        ? "Sales minus cost of goods sold."
        : `Leaves out ${sym}${s.uncosted_revenue.toLocaleString("en-NG")} of sales with no recorded cost.`,
    );
    const ex = line(
      "Total expenses",
      s.operating_expenses,
      "Running costs such as rent and transport. Buying stock is not counted here.",
    );
    const res = ws.getCell(
      `B${line("Estimated operating result", s.operating_result, "Gross profit minus expenses. Only as complete as the costs and expenses you record.")}`,
    );
    res.value = { formula: `B${gp}-B${ex}`, result: s.operating_result };
    if (s.other_income) line("Other income", s.other_income, "Not included in sales or profit above.");
    if (s.tax_collected) line("Tax collected", s.tax_collected, "Not included in sales.");
    line("Money received", s.cash_in, "Cash, transfers and card payments you actually received.");
    line("Money paid out", s.cash_out, "Expenses, stock purchases and cash refunds.");
    line("Number of transactions", s.transaction_count, "", "#,##0");
    head("Position when this file was made");
    line(
      "Customer outstanding balances",
      s.receivables,
      `${sym}${s.overdue.toLocaleString("en-NG")} of this is overdue.`,
    );
    line(
      "Inventory value",
      s.inventory_value,
      s.products_missing_cost
        ? `${s.products_missing_cost} product(s) have no cost price and are not counted.`
        : "Current stock at weighted average cost.",
    );
    line("Owed to suppliers", s.payables);
    ws.pageSetup = { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  }
  for (const key of only ? [only] : (Object.keys(SHEETS) as SheetKey[])) {
    const { cols, rows } = table(key, d);
    const ws = wb.addWorksheet(SHEETS[key], { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = cols.map((c) => ({ width: c.width }));
    const h = ws.addRow(cols.map((c) => c.title));
    h.height = 30;
    h.eachCell((c, i) => {
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.alignment = {
        vertical: "middle",
        wrapText: true,
        horizontal: cols[i - 1].kind === "money" || cols[i - 1].kind === "qty" ? "right" : "left",
      };
    });
    for (const r of rows) {
      const row = ws.addRow(r.map((v, i) => (cols[i].kind === "date" && typeof v === "string" ? excelDate(v) : v)));
      cols.forEach((c, i) => {
        const x = row.getCell(i + 1);
        if (c.kind === "money") x.numFmt = moneyFmt;
        if (c.kind === "date") {
          x.numFmt = "dd mmm yyyy";
          x.alignment = { horizontal: "left" };
        }
        if (c.kind === "qty") x.numFmt = "#,##0.###";
      });
    }
    if (rows.length) {
      ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length + 1, column: cols.length } };
      const tot = ws.addRow(["Total"]);
      tot.font = { bold: true };
      cols.forEach((c, i) => {
        const x = tot.getCell(i + 1);
        x.border = { top: { style: "medium", color: { argb: NAVY } } };
        if (c.total) {
          const L = ws.getColumn(i + 1).letter;
          x.value = {
            formula: `SUBTOTAL(109,${L}2:${L}${rows.length + 1})`,
            result: Math.round(rows.reduce((a, r) => a + Number(r[i] ?? 0), 0) * 100) / 100,
          };
          x.numFmt = c.kind === "money" ? moneyFmt : "#,##0.###";
        }
      });
    } else ws.addRow(["Nothing was recorded in this period."]).font = { italic: true, color: { argb: "FF52607A" } };
    ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:1" };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Text that starts like a formula is quoted so opening the file can never run it. */
const csvCell = (v: Cell) => {
  let s = v === null ? "" : String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function buildCsv(d: ExportData, key: SheetKey): string {
  const { cols, rows } = table(key, d);
  return "﻿" + [cols.map((c) => c.title), ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
