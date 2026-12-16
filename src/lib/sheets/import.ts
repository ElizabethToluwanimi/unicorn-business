import { EXPENSE_CATEGORIES, parseAmount, PAYMENT_METHODS } from "../format";
import { isDate } from "../periods";

export const FIELDS = {
  type: "Transaction type",
  date: "Date",
  customer: "Customer",
  phone: "Customer phone",
  product: "Product or description",
  quantity: "Quantity",
  unit_price: "Unit price",
  amount: "Amount or total",
  paid: "Amount paid",
  balance: "Balance owed",
  method: "Payment method",
  category: "Expense category",
  notes: "Notes",
  cost: "Cost price",
  price: "Selling price",
  stock: "Stock quantity",
  sku: "Product code",
} as const;
export type Field = keyof typeof FIELDS;
export type ImportKind = "sale" | "expense" | "customer_payment" | "debt" | "product" | "mixed";
export const FIELDS_FOR: Record<ImportKind, Field[]> = {
  sale: [
    "date",
    "customer",
    "phone",
    "product",
    "quantity",
    "unit_price",
    "amount",
    "paid",
    "balance",
    "method",
    "notes",
  ],
  expense: ["date", "category", "product", "amount", "method", "notes"],
  customer_payment: ["date", "customer", "amount", "method", "notes"],
  debt: ["date", "customer", "phone", "amount", "notes"],
  product: ["product", "sku", "category", "cost", "price", "stock"],
  mixed: [
    "type",
    "date",
    "customer",
    "product",
    "quantity",
    "unit_price",
    "amount",
    "paid",
    "balance",
    "category",
    "method",
    "notes",
  ],
};
export const REQUIRED: Record<ImportKind, Field[][]> = {
  sale: [["date"], ["product"], ["amount", "unit_price"]],
  expense: [["date"], ["amount"]],
  customer_payment: [["date"], ["customer"], ["amount"]],
  debt: [["customer"], ["amount"]],
  product: [["product"]],
  mixed: [["type"], ["date"], ["amount", "unit_price"]],
};
export type Mapping = Partial<Record<Field, number>>;
export type Options = {
  kind: ImportKind;
  mapping: Mapping;
  dateOrder: "dmy" | "mdy";
  assumePaid: boolean;
  today: string;
};
export type ImportRow = {
  row_number: number;
  kind: string | null;
  record: Record<string, unknown>;
  raw: Record<string, string>;
  error: string | null;
};

const HINTS: [Field, RegExp][] = [
  ["type", /^(type|transaction type|kind)$/],
  ["date", /date|^day$/],
  ["phone", /phone|mobile|whatsapp/],
  ["balance", /balance|outstanding|owing|owed|debt/],
  ["paid", /paid|deposit|received/],
  ["method", /method|mode|channel|paid by|payment type/],
  ["cost", /cost/],
  ["price", /selling|sale price/],
  ["stock", /stock|on hand|in store/],
  ["quantity", /qty|quantity|units|pieces|pcs/],
  ["unit_price", /unit|price|rate/],
  ["amount", /amount|total|value|naira|₦/],
  ["customer", /customer|client|buyer|name of|^name$/],
  ["category", /category|expense type|group/],
  ["sku", /sku|code/],
  ["product", /product|item|goods|description|details|particulars|service/],
  ["notes", /note|remark|comment/],
];
export function autoMap(headers: string[], kind: ImportKind): Mapping {
  const out: Mapping = {},
    used = new Set<number>(),
    allowed = FIELDS_FOR[kind];
  for (const [field, rx] of HINTS) {
    if (!allowed.includes(field)) continue;
    const i = headers.findIndex((h, n) => !used.has(n) && rx.test(h.trim().toLowerCase()));
    if (i >= 0) {
      out[field] = i;
      used.add(i);
    }
  }
  if (kind === "product" && out.product === undefined) {
    const i = headers.findIndex((h, n) => !used.has(n) && /name/i.test(h));
    if (i >= 0) out.product = i;
  }
  if (kind === "product" && out.price === undefined) {
    const i = headers.findIndex((h, n) => !used.has(n) && /price/i.test(h));
    if (i >= 0) out.price = i;
  }
  return out;
}

const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export function parseDate(v: string, order: "dmy" | "mdy"): string | null {
  const s = v.trim();
  let y: number, m: number, d: number, x: RegExpMatchArray | null;
  if ((x = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/))) {
    y = +x[1];
    m = +x[2];
    d = +x[3];
  } else if ((x = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/))) {
    const a = +x[1],
      b = +x[2];
    d = order === "dmy" ? a : b;
    m = order === "dmy" ? b : a;
    y = +x[3] < 100 ? 2000 + +x[3] : +x[3];
  } else if ((x = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[-\s]+([a-z]{3})[a-z]*[-,\s]+(\d{2,4})$/i))) {
    d = +x[1];
    m = MON.indexOf(x[2].toLowerCase()) + 1;
    y = +x[3] < 100 ? 2000 + +x[3] : +x[3];
  } else if ((x = s.match(/^([a-z]{3})[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i))) {
    m = MON.indexOf(x[1].toLowerCase()) + 1;
    d = +x[2];
    y = +x[3];
  } else if (/^\d{5}(\.\d+)?$/.test(s))
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 864e5).toISOString().slice(0, 10); // Excel serial
  else return null;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isDate(iso) ? iso : null;
}
const KINDS: [RegExp, string][] = [
  [/^(customer payment|payment|paid|debt payment|collection|received)$/, "customer_payment"],
  [/expense|spent|cost|payment out/, "expense"],
  [/debt|owing|owes|old balance/, "debt"],
  [/other income/, "other_income"],
  [/sale|sold|credit/, "sale"],
];
const CATS: [RegExp, (typeof EXPENSE_CATEGORIES)[number]][] = [
  [/transport|fare|fuel for car/i, "Transport"],
  [/rent/i, "Rent"],
  [/electric|nepa|light|fuel|diesel|power/i, "Electricity"],
  [/staff|salar|wage/i, "Staff"],
  [/advert|market|promo/i, "Advertising"],
  [/deliver|dispatch|waybill|logistic/i, "Delivery"],
  [/suppl|packag/i, "Supplies"],
  [/internet|data|airtime/i, "Internet"],
  [/mainten|repair/i, "Maintenance"],
];
const METHODS: [RegExp, (typeof PAYMENT_METHODS)[number]][] = [
  [/transfer|bank|trf/i, "Bank transfer"],
  [/pos/i, "POS"],
  [/card/i, "Card"],
  [/mobile|opay|palmpay|momo/i, "Mobile money"],
  [/cash/i, "Cash"],
];
const pick = <T extends string>(v: string, list: [RegExp, T][], dflt: T): T =>
  list.find(([r]) => r.test(v))?.[1] ?? dflt;

/** Turns sheet rows into records, or says plainly why a row cannot be used. Blank rows are skipped. */
export function mapRows(headers: string[], rows: string[][], o: Options): ImportRow[] {
  const out: ImportRow[] = [];
  rows.forEach((cells, n) => {
    if (cells.every((c) => !c?.trim())) return;
    const get = (f: Field) => (o.mapping[f] === undefined ? "" : (cells[o.mapping[f]!] ?? "").trim());
    const has = (f: Field) => o.mapping[f] !== undefined;
    const raw = Object.fromEntries(headers.map((h, i) => [h || `Column ${i + 1}`, cells[i] ?? ""]));
    const errors: string[] = [];
    const amount = (f: Field) => {
      const t = get(f);
      if (!t) return null;
      const v = parseAmount(t);
      if (v === null) errors.push(`${FIELDS[f]} "${t}" is not a number.`);
      else if (v < 0) errors.push(`${FIELDS[f]} is negative.`);
      return v;
    };
    let kind: string | null = o.kind === "mixed" ? null : o.kind;
    if (o.kind === "mixed") {
      const t = get("type").toLowerCase();
      kind = KINDS.find(([r]) => r.test(t))?.[1] ?? null;
      if (!kind)
        errors.push(t ? `"${get("type")}" is not a transaction type BizMind knows.` : "Transaction type is missing.");
    }
    let rec: Record<string, unknown> = {};
    if (kind === "product") {
      if (!get("product")) errors.push("Product name is missing.");
      rec = {
        name: get("product"),
        sku: get("sku") || null,
        category: get("category") || null,
        cost_price: amount("cost"),
        selling_price: amount("price"),
        opening_stock: amount("stock") ?? 0,
      };
    } else if (kind) {
      const dt = get("date") ? parseDate(get("date"), o.dateOrder) : null;
      if (!get("date")) {
        if (kind !== "debt") errors.push("Date is missing.");
      } else if (!dt) errors.push(`Date "${get("date")}" could not be read.`);
      else if (dt > o.today) errors.push("Date is in the future.");
      rec = { date: dt, notes: get("notes") || null, payment_method: pick(get("method"), METHODS, "Cash") };
      if (kind === "sale") {
        const desc = get("product"),
          q = has("quantity") ? amount("quantity") : 1,
          up = amount("unit_price");
        let total = amount("amount");
        const paid = amount("paid"),
          bal = amount("balance");
        if (!desc) errors.push("Product is missing.");
        if (q === null && !errors.some((e) => e.startsWith("Quantity"))) errors.push("Quantity is missing.");
        if (q === 0) errors.push("Quantity is zero.");
        if (total === null && up !== null && q) total = Math.round(up * q * 100) / 100;
        if (total === null && !errors.some((e) => /Amount|Unit/.test(e))) errors.push("Amount is missing.");
        if (total !== null && up !== null && q && Math.abs(up * q - total) >= 1)
          errors.push(`${q} × ${up} does not equal ${total}.`);
        const p = paid ?? (bal !== null && total !== null ? total - bal : o.assumePaid ? total : null);
        if (p === null && total !== null) errors.push("Nothing says how much was paid.");
        else if (p !== null && total !== null) {
          if (p > total || p < 0) errors.push("Amount paid is more than the total.");
          else if (p < total && !get("customer")) errors.push("This sale has a balance but no customer.");
        }
        rec = {
          ...rec,
          customer_name: get("customer") || null,
          customer_phone: get("phone") || null,
          amount_paid: p,
          items: [
            {
              description: desc,
              quantity: q,
              unit_price: up ?? (total !== null && q ? Math.round((total / q) * 100) / 100 : null),
              line_total: total,
            },
          ],
        };
      } else {
        const a = amount("amount") ?? amount("unit_price");
        if (a === null && !errors.length) errors.push("Amount is missing.");
        if (a === 0) errors.push("Amount is zero.");
        rec.amount = a;
        if (kind === "expense")
          rec = {
            ...rec,
            category: pick(`${get("category")} ${has("category") ? "" : get("product")}`, CATS, "Other"),
            description: get("product") || get("category") || null,
          };
        else if (kind === "other_income") rec.description = get("product") || get("notes") || null;
        else {
          if (!get("customer")) errors.push("Customer is missing.");
          rec = { ...rec, customer_name: get("customer") || null, customer_phone: get("phone") || null };
        }
      }
    }
    out.push({ row_number: n + 2, kind, record: rec, raw, error: errors.length ? errors.join(" ") : null });
  });
  return out;
}
