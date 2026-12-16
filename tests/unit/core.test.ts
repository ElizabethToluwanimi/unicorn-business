import { describe, expect, it } from "vitest";
import { money, parseAmount, shortMoney } from "@/lib/format";
import { change, openDaysLeft, resolvePeriod, todayIn } from "@/lib/periods";
import { parseNote } from "@/lib/scan/parse-note";
import { extractionSchema, review } from "@/lib/scan/extraction";

const T = "2026-12-16";
describe("amounts and periods", () => {
  it("reads amounts the way traders write them", () => {
    expect(["60k", "1.2m", "₦3,500", "N500", "2500.50", "3 thousand", "#200"].map(parseAmount)).toEqual([
      60000, 1200000, 3500, 500, 2500.5, 3000, 200,
    ]);
    expect(["", "abc", "6 dresses", "--5", "NaN"].map(parseAmount)).toEqual([null, null, null, null, null]);
    expect([money(60000), money(60000.5), money(-20), money(null), shortMoney(1234567)]).toEqual([
      "₦60,000",
      "₦60,000.50",
      "−₦20",
      "—",
      "₦1.2m",
    ]);
  });
  it("compares like with like", () => {
    expect(resolvePeriod({ period: "month" }, T)).toMatchObject({
      from: "2026-12-01",
      to: T,
      prev: { from: "2026-11-01", to: "2026-11-16" },
    });
    expect(resolvePeriod({ period: "month" }, "2026-03-31").prev).toMatchObject({
      from: "2026-02-01",
      to: "2026-02-28",
    });
    expect(resolvePeriod({ period: "last_month" }, "2026-01-10")).toMatchObject({
      from: "2025-12-01",
      to: "2025-12-31",
    });
    expect(resolvePeriod({ period: "week" }, T)).toMatchObject({ from: "2026-12-14", to: T });
    expect(resolvePeriod({ period: "custom", from: "2026-05-10", to: "2026-05-01" }, T)).toMatchObject({
      from: "2026-05-01",
      to: "2026-05-10",
    });
    expect(todayIn("Africa/Lagos", new Date("2026-12-15T23:30:00Z"))).toBe(T);
    expect(openDaysLeft(T, [1, 2, 3, 4, 5, 6])).toBe(14);
    expect([change(150, 100), change(5, 0)]).toEqual([50, null]);
  });
});

describe("informal notes", () => {
  const read = (s: string) => parseNote(s, T).map((e) => review(e, T).data);
  it("reads the example from the product brief", () => {
    const [a, b, ...rest] = read("Sept 12\nSarah 2 dresses 60k\npaid 40k\ntransport 3k");
    expect(rest).toEqual([]);
    expect(a).toMatchObject({
      kind: "sale",
      date: "2026-09-12",
      customer_name: "Sarah",
      total: 60000,
      amount_paid: 40000,
      outstanding: 20000,
      items: [{ description: "Dress", quantity: 2, unit_price: 30000, line_total: 60000 }],
    });
    expect(b).toMatchObject({ kind: "expense", category: "Transport", amount: 3000, date: "2026-09-12" });
  });
  it("reads the same thing said in one breath", () => {
    const r = read("Sarah 2 dresses 60k paid 40k, transport 3k");
    expect(r.map((x) => [x.kind, x.amount ?? x.total, x.amount_paid])).toEqual([
      ["sale", 60000, 40000],
      ["expense", 3000, null],
    ]);
  });
  it("does not treat every amount as a sale", () => {
    expect(
      read("Tunde paid 15k\nAda owes 8,000\nNEPA 5000\nbought 10 bags from Alhaji 50k paid\nmiscellaneous 900").map(
        (x) => [x.kind, x.customer_name ?? x.supplier_name, x.amount ?? x.total],
      ),
    ).toEqual([
      ["customer_payment", "Tunde", 15000],
      ["debt", "Ada", 8000],
      ["expense", null, 5000],
      ["stock_purchase", "Alhaji", 50000],
      ["unknown", null, 900],
    ]);
  });
  it("reads unit prices and customers after the goods", () => {
    expect(
      read("3 shirts @ 5k to-day\n2 bags to Mama Tobi 30k balance 10k").map((x) => [
        x.items[0].quantity,
        x.items[0].unit_price,
        x.total,
        x.customer_name,
        x.amount_paid,
      ]),
    ).toEqual([
      [3, 5000, 15000, null, null],
      [2, 15000, 30000, "Mama Tobi", 20000],
    ]);
  });
  it("leaves missing facts unknown and says so", () => {
    const { data, issues } = review(parseNote("2 gowns 45k", T)[0], T);
    expect(data.date).toBeNull();
    expect(data.amount_paid).toBeNull();
    expect(issues.filter((i) => i.level === "error").map((i) => i.field)).toEqual(["date", "amount_paid"]);
  });
  it("flags an assumed year, and puts a later date in last year", () => {
    const [e] = parseNote("28 Dec\nSold 1 cap 2k paid", T);
    expect(e.date).toBe("2025-12-28");
    expect(e.uncertain_fields).toContain("date");
  });
  it("ignores text with nothing to record", () => {
    expect(parseNote("God is good\nall the time", T)).toEqual([]);
  });
});

describe("checking what a reader returns", () => {
  const x = (o: object) =>
    review(extractionSchema.parse({ kind: "sale", date: "2026-12-01", confidence: 0.95, ...o }), T);
  it("catches sums that do not work instead of trusting them", () => {
    const r = x({
      items: [{ description: "Bag", quantity: 3, unit_price: 5000, line_total: 12000 }],
      total: 12000,
      amount_paid: 5000,
      outstanding: 5000,
    });
    expect(r.issues.map((i) => i.field)).toEqual(["items.0.unit_price", "amount_paid"].concat(["customer_name"]));
  });
  it("survives malformed output", () => {
    expect(
      extractionSchema.parse({ kind: "loan", items: null, total: "sixty", confidence: "high", category: "Juju" }),
    ).toMatchObject({ kind: "unknown", items: [], total: null, confidence: 0, category: null });
    expect(x({ date: "2026-02-31", items: [] }).issues.map((i) => i.field)).toContain("date");
    expect(
      x({ date: "2027-01-01", items: [{ description: "a", quantity: 1, unit_price: 5 }], amount_paid: 5 }).issues[0]
        .message,
    ).toMatch(/future/);
  });
});
