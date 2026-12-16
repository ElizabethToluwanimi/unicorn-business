import { parseAmount } from "../format";
import { addDays } from "../periods";
import type { Extraction } from "./extraction";

// Reads short typed or dictated notes ("Sarah 2 dresses 60k paid 40k") without any AI service.
// It only reports what is written. Anything it cannot place is returned as "unknown" for the owner to sort out.
const MONTH = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const AMT = String.raw`(?:₦|ngn|#)?\s*\d[\d,]*(?:\.\d+)?\s*(?:k|m|thousand|million)?(?:\s*naira)?(?![a-z\d])`;
const EXPENSES: [RegExp, NonNullable<Extraction["category"]>][] = [
  [/\b(transport\w*|t\/?fare|bus fare|taxi|uber|bolt|keke|okada|fare)\b/i, "Transport"],
  [/\b(rent|shop rent)\b/i, "Rent"],
  [/\b(nepa|light bill|electricity|fuel|petrol|diesel|gen(erator)?|prepaid|token)\b/i, "Electricity"],
  [/\b(salary|salaries|staff|wages?|workers?)\b/i, "Staff"],
  [/\b(advert\w*|ads?|promo|flyers?|boost)\b/i, "Advertising"],
  [/\b(delivery|dispatch|waybill|logistics)\b/i, "Delivery"],
  [/\b(data|internet|wifi|airtime|subscription)\b/i, "Internet"],
  [/\b(repairs?|maintenance|servicing)\b/i, "Maintenance"],
  [/\b(supplies|nylon|packaging|stationery)\b/i, "Supplies"],
];
const blank = (source: string, date: string | null): Extraction => ({
  kind: "unknown",
  date,
  customer_name: null,
  supplier_name: null,
  items: [],
  total: null,
  amount_paid: null,
  outstanding: null,
  amount: null,
  category: null,
  payment_method: null,
  notes: null,
  source_text: source,
  confidence: 0.4,
  uncertain_fields: [],
});
const title = (s: string) =>
  s
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\b[a-z]/g, (c) => c.toUpperCase());
const singular = (s: string) =>
  s
    .replace(/(ss|sh|ch|x)es$/i, "$1")
    .replace(/ies$/i, "y")
    .replace(/([^s])s$/i, "$1");
const product = (s: string, n: number) => {
  const t = s
    .replace(/\b(of|for|at|@|each|the|some|pcs|pieces?)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return null;
  const x = n !== 1 ? singular(t) : t;
  return x[0].toUpperCase() + x.slice(1).toLowerCase();
};
const method = (s: string): Extraction["payment_method"] =>
  /\b(transfer|trf|bank)\b/i.test(s)
    ? "Bank transfer"
    : /\bpos\b/i.test(s)
      ? "POS"
      : /\bcash\b/i.test(s)
        ? "Cash"
        : null;
const amt = (s: string) => parseAmount(s);

export function readDate(line: string, today: string): { date: string; assumed: boolean; rest: string } | null {
  let m: RegExpMatchArray | null;
  if ((m = line.match(/^\s*(today|yesterday)\b[:,-]?/i)))
    return {
      date: m[1].toLowerCase() === "today" ? today : addDays(today, -1),
      assumed: false,
      rest: line.slice(m[0].length),
    };
  let d: number, mo: number, y: string | undefined;
  const names = MONTH.join("|");
  if (
    (m = line.match(
      new RegExp(
        String.raw`^\s*(?:(?:mon|tue|wed|thu|fri|sat|sun)\w*,?\s+)?(?:(${names})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?|(\d{1,2})(?:st|nd|rd|th)?\s+(${names})[a-z]*\.?)(?:,?\s+(20\d{2}))?(?![\d,]*\s*k\b)[:,-]?(?=\s|$)`,
        "i",
      ),
    ))
  ) {
    d = Number(m[2] ?? m[3]);
    mo = MONTH.indexOf((m[1] ?? m[4]).slice(0, 3).toLowerCase()) + 1;
    y = m[5];
  } else if ((m = line.match(/^\s*(\d{1,2})[/.-](\d{1,2})(?:[/.-](20\d{2}|\d{2}))?[:,-]?(?=\s|$)/))) {
    d = Number(m[1]);
    mo = Number(m[2]);
    y = m[3]?.padStart(4, "20");
  } // day first, as written in Nigeria
  else return null;
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
  const mk = (yr: number) => `${yr}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  let out = mk(Number(y ?? today.slice(0, 4)));
  if (!y && out > today) out = mk(Number(today.slice(0, 4)) - 1);
  return Number.isNaN(Date.parse(out)) ? null : { date: out, assumed: !y, rest: line.slice(m[0].length) };
}

export function parseNote(text: string, today: string): Extraction[] {
  const out: Extraction[] = [];
  let day: string | null = null,
    assumed = false,
    sale: Extraction | null = null;
  const lines = text
    .replace(/\r/g, "")
    .split(/\n|;|\.\s+|,\s+(?=[A-Za-z₦])|(?<=\d[km]?)\s+(?=(?:paid|balance|bal|deposit(?:ed)?)\s+(?:₦|ngn|#)?\s*\d)/i);
  for (const raw of lines) {
    let line = raw.trim().replace(/[.,]$/, "");
    if (!line) continue;
    const dt = readDate(line, today);
    if (dt) {
      day = dt.date;
      assumed = dt.assumed;
      sale = null;
      line = dt.rest.trim();
      if (!line) continue;
    }
    const push = (p: Partial<Extraction>) => {
      const e = { ...blank(raw.trim(), day), payment_method: method(line), ...p };
      if (assumed) e.uncertain_fields = [...e.uncertain_fields, "date"];
      out.push(e);
      return e;
    };
    let m: RegExpMatchArray | null;

    // "paid 40k", "balance 20k": belongs to the sale just above.
    if (
      (m = line.match(
        new RegExp(
          String.raw`^(?:(?:she|he|they|and)\s+)?(paid|deposit(?:ed)?|part payment|balance|bal|owes|owing|remaining)\s*:?\s*(${AMT})`,
          "i",
        ),
      )) &&
      sale
    ) {
      const v = amt(m[2]);
      if (/^(paid|dep|part)/i.test(m[1])) sale.amount_paid = v;
      else sale.outstanding = v;
      sale.payment_method ??= method(line);
      sale.source_text += `\n${raw.trim()}`;
      continue;
    }
    if (/^(paid|fully paid|paid in full|full payment)$/i.test(line) && sale) {
      sale.amount_paid = sale.total;
      sale.source_text += `\n${raw.trim()}`;
      continue;
    }
    if (
      (m = line.match(new RegExp(String.raw`^([a-z][a-z .'-]*?)\s+(?:paid|don pay|payed)\s*:?\s*(${AMT})`, "i"))) &&
      !EXPENSES.some(([r]) => r.test(line))
    ) {
      const who = title(m[1]);
      if (sale && sale.amount_paid === null && sale.customer_name?.toLowerCase() === who.toLowerCase()) {
        sale.amount_paid = amt(m[2]);
        sale.source_text += `\n${raw.trim()}`;
      } else push({ kind: "customer_payment", customer_name: who, amount: amt(m[2]), confidence: 0.85 });
      continue;
    }
    if (
      (m = line.match(
        new RegExp(String.raw`^([a-z][a-z .'-]*?)\s+(?:owes?|owing|is owing|debt)\s*(?:me)?\s*:?\s*(${AMT})`, "i"),
      ))
    ) {
      sale = null;
      push({ kind: "debt", customer_name: title(m[1]), amount: amt(m[2]), confidence: 0.85 });
      continue;
    }

    const exp = EXPENSES.find(([r]) => r.test(line));
    const amounts = [...line.matchAll(new RegExp(AMT, "gi"))].map((x) => x[0]);
    const startsWithExpense =
      exp && (exp[0].exec(line)?.index ?? 99) <= (/^(paid|bought|spent|for)\b/i.test(line) ? 14 : 2);
    if (startsWithExpense && amounts.length) {
      sale = null;
      const v = amt(amounts[amounts.length - 1]);
      push({
        kind: "expense",
        category: exp[1],
        amount: v,
        notes:
          title(
            line
              .replace(amounts[amounts.length - 1], "")
              .replace(/^(paid|bought|spent|for)\s+/i, "")
              .trim()
              .toLowerCase(),
          ) || null,
        confidence: 0.9,
      });
      continue;
    }
    const buy = line.match(/^(bought|purchased|restock(?:ed)?)\s+/i);
    const body = line.replace(/^(bought|purchased|restock(?:ed)?|sold)\s+/i, "");
    // [name] qty item [@ price] [amount]  —  "Sarah 2 dresses 60k", "2 bags to Tunde 30k", "3 shirts @ 5k"
    if (
      (m = body.match(
        new RegExp(
          String.raw`^([a-z][a-z .'-]*?)?\s*[:-]?\s*\b(\d{1,4}(?:\.\d+)?)\s*(?!k\b|m\b|,\d|\d)(?:x\s*)?([a-z][a-z '&/-]*?)(?:\s+(?:to|for|from)\s+([a-z][a-z .'-]*?))?\s*(@|at|each)?\s*(${AMT})(.*)$`,
          "i",
        ),
      ))
    ) {
      const n = Number(m[2]),
        v = amt(m[6]),
        each = !!m[5] || /\beach\b/i.test(m[7]);
      const who = m[4] ? title(m[4]) : m[1] ? title(m[1].replace(/\b(bought|buy|took|collected)\b/gi, "")) : null;
      const item = {
        description: product(m[3], n),
        quantity: n,
        unit_price: each ? v : null,
        line_total: each && v !== null ? v * n : v,
      };
      const rest = m[7] ?? "";
      const pd = rest.match(new RegExp(String.raw`\b(?:paid|dep\w*)\s*(${AMT})`, "i")),
        bal = rest.match(new RegExp(String.raw`\b(?:bal\w*|owes|owing)\s*(${AMT})`, "i"));
      sale = push({
        kind: buy ? "stock_purchase" : "sale",
        [buy ? "supplier_name" : "customer_name"]: who || null,
        items: [item],
        total: item.line_total,
        amount_paid: pd ? amt(pd[1]) : /\b(paid|cash)\b/i.test(rest) ? item.line_total : null,
        outstanding: bal ? amt(bal[1]) : null,
        confidence: 0.85,
      });
      continue;
    }
    // "gown 45k sold": an item and a price, but no quantity.
    if (amounts.length === 1 && /^(sold|sale)\b|\bsold\b/i.test(line)) {
      const v = amt(amounts[0]);
      sale = push({
        kind: "sale",
        items: [
          {
            description: product(line.replace(amounts[0], "").replace(/\b(sold|sale)\b/gi, ""), 1),
            quantity: null,
            unit_price: null,
            line_total: v,
          },
        ],
        total: v,
        confidence: 0.6,
      });
      continue;
    }
    if (exp && amounts.length) {
      push({
        kind: "expense",
        category: exp[1],
        amount: amt(amounts[amounts.length - 1]),
        notes: line,
        confidence: 0.65,
        uncertain_fields: ["category"],
      });
      continue;
    }
    if (amounts.length) push({ amount: amt(amounts[amounts.length - 1]), notes: line });
    else if (sale) {
      sale.notes = [sale.notes, line].filter(Boolean).join(". ");
      sale.source_text += `\n${raw.trim()}`;
    }
    // A line with no amount and nothing to attach to is kept visible in the original note.
  }
  return out;
}
