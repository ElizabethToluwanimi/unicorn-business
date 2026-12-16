import { mkdirSync, readFileSync } from "node:fs";
import { test } from "@playwright/test";
import { signUp, sql } from "./helpers.ts";
// Not a check: draws the main screens with sample data so a person can look at them. Run with SHOTS=1.
test.skip(!process.env.SHOTS, "only when SHOTS=1");
test("screens", async ({ page }) => {
  test.setTimeout(240_000);
  mkdirSync("test-results/shots", { recursive: true });
  const email = await signUp(page);
  await sql(`select set_config('seed.email','${email}',false);` + readFileSync("supabase/seed.sql", "utf8"));
  const [q] = await sql("select id from quotations order by created_at desc limit 1"),
    [t] = await sql("select transaction_id id from debts order by outstanding desc limit 1");
  for (const [w, h, n] of [
    [390, 844, "m"],
    [1366, 900, "d"],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    for (const [name, p] of Object.entries({
      land: "/",
      home: "/home",
      activity: "/activity",
      record: "/record",
      sale: "/record/sale",
      txn: `/activity/${t.id}`,
      debts: "/debts",
      inv: "/inventory",
      reports: "/reports",
      health: "/health",
      quote: `/quotations/${q.id}`,
      goals: "/goals",
      ask: "/ask",
      scan: "/scan?kind=note",
      follow: "/follow-ups",
    })) {
      await page.goto(p);
      await page.waitForTimeout(350);
      if (name === "ask") {
        await page.getByRole("button", { name: "Why did my expenses increase?" }).click();
        await page.waitForTimeout(1500);
      }
      if (name === "scan") {
        await page.getByLabel("What happened?").fill("Sept 12\nSarah 2 dresses 60k\npaid 40k\ntransport 3k");
        await page.getByRole("button", { name: "Read my note" }).click();
        await page.waitForURL(/scan\/.+/);
        await page.waitForTimeout(600);
      }
      await page.screenshot({ path: `test-results/shots/${n}-${name}.png`, fullPage: true });
    }
  }
});
