export const CURRENCIES = [
  { code: "NGN", label: "Nigerian naira (₦)" },
  { code: "GHS", label: "Ghanaian cedi (GH₵)" },
  { code: "KES", label: "Kenyan shilling (KSh)" },
  { code: "USD", label: "US dollar ($)" },
  { code: "GBP", label: "British pound (£)" },
] as const;
const SYMBOL: Record<string, string> = { NGN: "₦", GHS: "GH₵", KES: "KSh ", USD: "$", GBP: "£" };
export const symbol = (currency = "NGN") => SYMBOL[currency.trim()] ?? `${currency.trim()} `;

/** ₦60,000 for whole amounts, ₦60,000.50 otherwise. */
export function money(v: number | string | null | undefined, currency = "NGN") {
  if (v === null || v === undefined || v === "") return "—";
  const n = Math.round(Number(v) * 100) / 100;
  const whole = Number.isInteger(n);
  const s = Math.abs(n).toLocaleString("en-NG", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
  return `${n < 0 ? "−" : ""}${symbol(currency)}${s}`;
}
/** For chart axes only: ₦1.2m. */
export function shortMoney(n: number, currency = "NGN") {
  const a = Math.abs(n),
    s = symbol(currency);
  const f = (x: number, u: string) => `${n < 0 ? "−" : ""}${s}${Number(x.toFixed(1))}${u}`;
  return a >= 1e9 ? f(a / 1e9, "b") : a >= 1e6 ? f(a / 1e6, "m") : a >= 1e3 ? f(a / 1e3, "k") : f(a, "");
}
export const qty = (v: number | string | null | undefined) =>
  v === null || v === undefined ? "—" : Number(v).toLocaleString("en-NG", { maximumFractionDigits: 3 });

/** Reads amounts the way traders write them: "60k", "1.2m", "₦3,500". Returns null when it is not an amount. */
export function parseAmount(input: string | number | null | undefined): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? Math.round(input * 100) / 100 : null;
  if (!input) return null;
  const m = input
    .trim()
    .toLowerCase()
    .replace(/^(₦|ngn|n(?=\s*\d)|#)\s*/, "")
    .replace(/[,\s]/g, "")
    .match(/^(-?\d+(?:\.\d+)?)(k|m|thousand|million)?(?:naira)?$/);
  if (!m) return null;
  const mult = m[2]?.startsWith("k") || m[2] === "thousand" ? 1e3 : m[2] ? 1e6 : 1;
  return Math.round(Number(m[1]) * mult * 100) / 100;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
/** 12 Sep 2026, from an ISO date, with no time-zone shifting. */
export function date(iso: string | null | undefined, year = true) {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}${year ? ` ${y}` : ""}`;
}
export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-NG")} ${n === 1 ? one : many}`;

export const TXN_LABEL: Record<string, string> = {
  sale: "Sale",
  credit_sale: "Credit sale",
  expense: "Expense",
  customer_payment: "Customer payment",
  stock_purchase: "Stock purchase",
  supplier_payment: "Supplier payment",
  stock_adjustment: "Stock adjustment",
  refund: "Refund",
  other_income: "Other income",
  opening_balance: "Old balance",
  debt_writeoff: "Debt written off",
};
export const EXPENSE_CATEGORIES = [
  "Transport",
  "Rent",
  "Electricity",
  "Staff",
  "Advertising",
  "Delivery",
  "Supplies",
  "Internet",
  "Maintenance",
  "Other",
] as const;
export const PAYMENT_METHODS = ["Cash", "Bank transfer", "POS", "Card", "Mobile money", "Other"] as const;
export const BUSINESS_CATEGORIES = [
  "Fashion",
  "Retail shop",
  "Food",
  "Beauty",
  "Salon",
  "Electronics and accessories",
  "Wholesale",
  "WhatsApp seller",
  "Instagram seller",
  "Services",
  "Other",
] as const;
