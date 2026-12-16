import { expect, type Page } from "@playwright/test";
export const sql = async (q: string) =>
  (await fetch("http://127.0.0.1:54321/__test/sql", { method: "POST", body: q })).json() as Promise<
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- ad hoc test queries
    Record<string, any>[]
  >;
export const aiMode = (m: "good" | "down" | "liar" | "unreadable") =>
  fetch("http://127.0.0.1:54400/mode", { method: "POST", body: m });
export const mail = async (to: string, kind: string) => {
  const all = (await (await fetch("http://127.0.0.1:54321/__test/mail")).json()) as {
    to: string;
    kind: string;
    link: string;
  }[];
  return all.filter((m) => m.to === to && m.kind === kind).at(-1)!.link;
};
export const PASS = "market-day-42";
let n = 0;
export async function signUp(page: Page, shop = "Amaka Fabrics") {
  const email = `owner${Date.now()}${n++}@example.test`;
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Amaka Obi");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Phone number").fill("08031234567");
  await page.getByLabel("Password", { exact: true }).fill(PASS);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto(await mail(email, "signup"));
  await expect(page.getByText("Tell us about your business")).toBeVisible();
  await page.getByLabel("Business name").fill(shop);
  await page.getByLabel("What kind of business?").selectOption("Fashion");
  await page.getByLabel("Where is it?").fill("Bodija, Ibadan");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Do you already have business records?" })).toBeVisible();
  return email;
}
export async function addProduct(
  page: Page,
  p: { name: string; price: string; cost?: string; stock?: string; low?: string },
) {
  await page.goto("/inventory/new");
  await page.getByLabel("Name", { exact: true }).fill(p.name);
  await page.getByLabel("Selling price").fill(p.price);
  if (p.cost) await page.getByLabel("Cost price").fill(p.cost);
  if (p.stock) await page.getByLabel("In stock now").fill(p.stock);
  if (p.low) await page.getByLabel("Warn me when I have").fill(p.low);
  await page.getByRole("button", { name: "Add product" }).click();
  await expect(page.getByRole("heading", { name: p.name, exact: true })).toBeVisible();
}
export const figure = (page: Page, label: string | RegExp) =>
  page.locator("dt", { hasText: label }).first().locator("xpath=following-sibling::dd[1]");
export const toast = (page: Page, text: string | RegExp) =>
  expect(page.locator("div[role=status]").getByText(text)).toBeVisible();
