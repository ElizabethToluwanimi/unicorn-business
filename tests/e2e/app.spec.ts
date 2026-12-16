import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import ExcelJS from "exceljs";
import { addProduct, aiMode, figure, mail, signUp, sql, toast } from "./helpers.ts";
const png = (seed: number) => {
  const b = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  return Buffer.concat([b, Buffer.from(`#${seed}`)]);
};
test.beforeEach(async () => {
  await aiMode("good");
});

test("sign up, sign out, sign in, reset password, and no entry without signing in", async ({ page }) => {
  for (const p of ["/home", "/activity", "/admin", "/api/export?from=2026-01-01&to=2026-01-31"]) {
    const r = await page.goto(p);
    expect(p.startsWith("/api") ? r!.status() : page.url()).toEqual(
      p.startsWith("/api") ? 401 : expect.stringContaining("/login"),
    );
  }
  const email = await signUp(page);
  await page.goto("/more");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/login/);
  await page.goto("/home");
  await expect(page).toHaveURL(/login/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("The email or password is not correct.")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(email);
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("a reset link is on its way")).toBeVisible();
  const link = await mail(email, "recovery");
  await page.goto(link);
  await page.getByLabel("New password", { exact: true }).fill("new-pass-2026");
  await page.getByLabel("New password again").fill("new-pass-2026");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByRole("heading", { name: "Amaka Fabrics" })).toBeVisible();
  await page.context().clearCookies();
  await page.goto(link);
  await expect(page.getByText("That link has expired")).toBeVisible();
  await page.goto("/login?next=//evil.example");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("new-pass-2026");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("http://localhost:3100/home");
});

test("credit sale, payment, refund, correction and void all reach the dashboard", async ({ page }) => {
  await signUp(page);
  await addProduct(page, { name: "Dress", price: "30k", cost: "18,000", stock: "10", low: "3" });
  await page.goto("/record/sale");
  await page.getByLabel("What did you sell?").fill("dre");
  await page.getByRole("option", { name: /Dress/ }).click();
  await page.getByLabel("Quantity").fill("2");
  await expect(page.getByLabel("Price of each")).toHaveValue("30,000");
  await page.getByLabel("How much was paid?").fill("40k");
  await page.getByRole("button", { name: "Save sale" }).click();
  await expect(page.getByText("Add the customer who owes the balance.")).toBeVisible();
  await page.getByRole("combobox", { name: "Customer" }).fill("Sarah Bello");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Save sale" }).click();
  await expect(page.getByRole("heading", { name: "Sale to Sarah Bello" })).toBeVisible();
  await expect(figure(page, "Still owed")).toHaveText("₦20,000");
  await page.goto("/home");
  await expect(page.getByLabel("Today", { exact: true }).getByText("₦60,000")).toBeVisible();
  await expect(figure(page, "Estimated gross profit")).toHaveText("₦24,000");
  await expect(figure(page, "Customers owe you")).toHaveText("₦20,000");
  await expect(figure(page, "Stock value")).toHaveText("₦144,000");
  await page.goto("/debts");
  await page.getByRole("link", { name: "Record payment" }).last().click();
  await page.getByLabel("How much did they pay?").fill("5000");
  await page.getByRole("button", { name: "Save payment" }).click();
  await expect(page).toHaveURL(/debts/);
  await expect(page.getByText("₦45,000 paid of ₦60,000")).toBeVisible();
  await page.goto("/home");
  await expect(page.getByLabel("Today", { exact: true }).getByText("₦60,000")).toBeVisible();
  await expect(figure(page, "Customers owe you")).toHaveText("₦15,000"); // a debt payment is not a new sale
  await page.goto("/activity?type=all_sales");
  await page.getByRole("link", { name: "2 Dress" }).click();
  await page.getByRole("link", { name: "Refund" }).click();
  await page.getByLabel(/How many came back/).fill("1");
  await page.getByLabel("Why was it returned?").fill("Too small");
  await expect(
    page.getByText("₦15,000 comes off what the customer owes. ₦15,000 goes back to the customer."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save refund" }).click();
  await expect(figure(page, "Still owed")).toHaveText("₦0");
  await page.getByRole("button", { name: "Void" }).click();
  await page.getByLabel("Reason").fill("test");
  await page.getByRole("button", { name: "Void record" }).click();
  await expect(page.getByText("Void the refund first")).toBeVisible();
  await page.goto("/record/expense");
  await page.getByLabel("How much did you spend?").fill("3k");
  await page.getByLabel("What was it for?").selectOption("Transport");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByRole("heading", { name: "Transport" })).toBeVisible();
  await page.getByRole("link", { name: "Correct" }).click();
  await page.getByLabel("How much did you spend?").fill("3500");
  await page.getByLabel("What was wrong?").fill("Wrong amount");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(figure(page, "Amount")).toHaveText("₦3,500");
  await page.goto("/home");
  await expect(figure(page, "Expenses today")).toHaveText("₦3,500");
  await expect(figure(page, "Estimated gross profit")).toHaveText("₦12,000");
  await page.goto("/inventory");
  await expect(page.getByText("9", { exact: true })).toBeVisible();
  const [x] = await sql(
    "select (select sum(qty_delta) from inventory_movements m where m.product_id=p.id)=p.stock_qty ok from products p order by created_at desc limit 1",
  );
  expect(x.ok).toBe(true);
});

test("selling more than is in stock asks first; buying stock and correcting counts work", async ({ page }) => {
  await signUp(page);
  await addProduct(page, { name: "Cap", price: "2000", cost: "1000", stock: "1" });
  await page.getByRole("link", { name: "Record sale" }).click();
  await page.getByLabel("Quantity").fill("3");
  await page.getByRole("button", { name: "Save sale" }).click();
  await expect(page.getByText("Only 1 of Cap in stock.")).toBeVisible();
  await page.getByRole("button", { name: "Save anyway" }).click();
  await expect(page.getByRole("heading", { name: "Sale", exact: true })).toBeVisible();
  await page.goto("/inventory");
  await expect(page.getByText("Below zero, count again")).toBeVisible();
  await page.goto("/record/purchase");
  await page.getByLabel("What did you buy?").fill("Cap");
  await page.keyboard.press("Escape");
  await page.getByLabel("Quantity").fill("10");
  await page.getByLabel("Cost of each").fill("1200");
  await page.getByRole("button", { name: "Nothing yet" }).click();
  await page.getByRole("combobox", { name: "Supplier" }).fill("Alhaji Musa");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Save purchase" }).click();
  await expect(figure(page, "You still owe")).toHaveText("₦12,000");
  await page.goto("/suppliers");
  await page.getByRole("link", { name: "Alhaji Musa" }).click();
  await page.getByRole("link", { name: "Record payment" }).click();
  await page.getByRole("button", { name: /Full balance/ }).click();
  await page.getByRole("button", { name: "Save payment" }).click();
  await expect(figure(page, "You owe")).toHaveText("₦0");
  await page.goto("/record/adjustment");
  await page.getByLabel("Product").fill("Cap");
  await page.keyboard.press("Escape");
  await page.getByLabel("How many do you actually have?").fill("7");
  await page.getByLabel("Why is it different?").selectOption("Damaged or expired");
  await page.getByRole("button", { name: "Save new count" }).click();
  await expect(figure(page, "In stock now")).toHaveText("7");
  await expect(page.getByText("Damaged or expired").first()).toBeVisible();
});

test("the handwritten example becomes two records only after review", async ({ page }) => {
  await signUp(page);
  await aiMode("down");
  await page.goto("/scan?kind=note");
  await page.getByLabel("What happened?").fill("Sept 12\nSarah 2 dresses 60k\npaid 40k\ntransport 3k");
  await page.getByRole("button", { name: "Read my note" }).click();
  await expect(page.getByRole("heading", { name: "Review your note" })).toBeVisible(); // falls back to the built-in reader when AI is down
  expect(
    (
      await sql(
        "select count(*) n from transactions t join businesses b on b.id=t.business_id where b.id=(select id from businesses order by created_at desc limit 1)",
      )
    )[0].n,
  ).toBe(0);
  const one = page.getByRole("group", { name: "Record 1" });
  await expect(one.getByLabel("Customer")).toHaveValue("Sarah");
  await expect(one.getByLabel("Product")).toHaveValue("Dress");
  await expect(one.getByText("₦20,000 of ₦60,000 still to pay")).toBeVisible();
  await one.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("link", { name: "Saved" })).toHaveCount(1);
  await page.getByRole("group", { name: "Record 2" }).getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("2 records saved from this note")).toBeVisible();
  await page.goto("/debts");
  await expect(page.getByText("₦20,000").first()).toBeVisible();
  await page.goto("/scan?kind=note");
  await page.getByLabel("What happened?").fill("Sept 12\ntransport 3k");
  await page.getByRole("button", { name: "Read my note" }).click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText(/This looks the same as TX/)).toBeVisible();
});

test("notebook scan: read, review, fix, reject, duplicate upload, unreadable page and AI outage", async ({ page }) => {
  await signUp(page);
  await page.goto("/scan");
  const pick = page.getByLabel("Choose files", { exact: true }).last();
  await pick.setInputFiles({ name: "page1.png", mimeType: "image/png", buffer: png(Date.now()) });
  await expect(page.getByRole("heading", { name: "Review this page" })).toBeVisible();
  await expect(page.getByText("2 records extracted successfully. 1 needs review.")).toBeVisible();
  expect(
    await page.getByAltText("The original page you uploaded").evaluate((i: HTMLImageElement) => i.naturalWidth),
  ).toBeGreaterThan(0);
  const hard = page.getByRole("group", { name: "Record 3" });
  await expect(hard.getByText("Hard to read", { exact: true })).toBeVisible();
  await hard.getByRole("button", { name: "Confirm" }).click();
  await expect(hard.getByText("Fill in the marked boxes first.")).toBeVisible();
  await hard.getByRole("button", { name: "Reject" }).click();
  await expect(page.getByRole("button", { name: "Rejected. Undo" })).toBeVisible();
  await page.getByRole("group", { name: "Record 1" }).getByLabel("Quantity").fill("2");
  await page.getByRole("group", { name: "Record 1" }).getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("link", { name: "Saved" })).toHaveCount(1);
  await page.getByRole("link", { name: "Saved" }).click();
  await expect(page.getByText("2 × ₦45,000")).toBeVisible();
  await expect(page.getByText("Scanned")).toBeVisible();
  await page.goto("/scan");
  await expect(page.getByText("3 records found, 1 saved, 1 to review")).toBeVisible();
  const [f] = await sql("select id from uploaded_documents order by created_at desc limit 1");
  expect(f.id).toBeTruthy();
  const buf = png(1);
  await pick.setInputFiles({ name: "a.png", mimeType: "image/png", buffer: buf });
  await expect(page.getByRole("heading", { name: "Review this page" })).toBeVisible();
  await page.goto("/scan");
  const before = (await sql("select count(*) n from uploaded_documents"))[0].n;
  await pick.setInputFiles({ name: "again.png", mimeType: "image/png", buffer: buf });
  await expect(page.getByRole("heading", { name: "Review this page" })).toBeVisible();
  expect((await sql("select count(*) n from uploaded_documents"))[0].n).toBe(before);
  await aiMode("unreadable");
  await page.goto("/scan");
  await pick.setInputFiles({ name: "blur.png", mimeType: "image/png", buffer: png(2) });
  await expect(page.getByText("We couldn't read this page clearly. Try taking another picture.")).toBeVisible();
  await aiMode("down");
  await pick.setInputFiles({ name: "down.png", mimeType: "image/png", buffer: png(3) });
  await expect(page.getByText("The reading service is busy. Your picture is saved.")).toBeVisible();
  await aiMode("good");
  await page.getByRole("button", { name: "Try again" }).first().click();
  await expect(page.getByText("3 records found. Review before importing.")).toBeVisible();
  await pick.setInputFiles({
    name: "virus.png",
    mimeType: "image/png",
    buffer: Buffer.from("<script>alert(1)</script>"),
  });
  await expect(page.getByText("Use a JPG, PNG or WebP photo, or a PDF.")).toBeVisible();
  await page.goto("/scan?kind=receipt");
  await page
    .getByLabel("Choose files", { exact: true })
    .last()
    .setInputFiles({ name: "r.png", mimeType: "image/png", buffer: png(4) });
  await expect(page.getByLabel("What was this?")).toHaveValue("stock_purchase");
  await page.getByLabel("What was this?").selectOption("expense");
  await expect(page.getByLabel("Amount", { exact: true })).toHaveValue("7,500");
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("1 record saved from this page")).toBeVisible();
});

test("spreadsheet import explains problems, then refuses to import the same rows twice; export matches", async ({
  page,
}, info) => {
  await signUp(page);
  const file = {
    name: "sales.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      'My shop 2026,,,,,\nDate,Customer Name,Item,Qty,Total,Amount Paid\n5/1/2026,Tunde,Bag,2,"20,000",15000\n6/1/2026,,Belt,1,3k,3k\n45/1/2026,Ada,Bag,1,10000,10000\n',
    ),
  };
  const up = async () => {
    await page.goto("/import");
    await page.getByLabel("Spreadsheet file").setInputFiles(file);
    await expect(page.getByText("2 rows ready")).toBeVisible();
    await expect(page.getByText('Date "45/1/2026" could not be read.')).toBeVisible();
    await page.getByRole("button", { name: "Import 2 rows" }).click();
  };
  await up();
  await expect(page.getByText("2 records imported")).toBeVisible();
  await page.getByRole("link", { name: "See what failed" }).click();
  await expect(page.getByText("Row 4")).toBeVisible();
  await up();
  await expect(page.getByText("Nothing new was imported")).toBeVisible();
  await page.goto("/export");
  await page.getByLabel("Month").selectOption("January");
  await page.getByLabel("Year").selectOption("2026");
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download", exact: true }).click(),
  ]);
  expect(d.suggestedFilename()).toBe("Amaka-Fabrics-records-2026-01-01-to-2026-01-31.xlsx");
  const p = info.outputPath("e.xlsx");
  await d.saveAs(p);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(p);
  const s = wb.getWorksheet("Sales")!;
  expect(s.rowCount).toBe(4);
  expect(s.getCell("K4").result).toBe(5000);
  expect(wb.getWorksheet("Business summary")!.getCell("B6").value).toBe(23000);
  await page.getByRole("button", { name: "Between two dates" }).click();
  await page.getByLabel("From", { exact: true }).fill("2026-01-06");
  await page.getByLabel("To", { exact: true }).fill("2026-01-06");
  await page.getByLabel("What to download").selectOption("sales");
  await page.getByLabel("File type").selectOption("csv");
  const [c] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download", exact: true }).click(),
  ]);
  const q = info.outputPath("e.csv");
  await c.saveAs(q);
  const text = execFileSync("cat", [q]).toString();
  expect(text).toContain("Belt");
  expect(text).not.toContain("Tunde");
});

test("quotation to invoice to payment, with PDFs, counts the sale once", async ({ page }, info) => {
  await signUp(page);
  await page.goto("/quotations/new");
  await page.getByLabel("Customer", { exact: true }).fill("Grace Events");
  await page.getByLabel("Product or service").fill("Aso ebi sewing");
  await page.getByLabel("Quantity").fill("10");
  await page.getByLabel("Unit price").fill("25k");
  await page.getByLabel(/^Discount/).fill("10000");
  await page.getByLabel(/^Tax rate/).fill("7.5");
  await expect(figure(page, "Total").last()).toBeVisible();
  await page.getByRole("button", { name: "Save quotation" }).click();
  await expect(page.getByRole("heading", { name: /^QT-\d{4}-0001$/ })).toBeVisible();
  const pdf = async (path: string) => {
    const r = await page.request.get(path);
    expect(r.headers()["content-type"]).toBe("application/pdf");
    const f = info.outputPath("d.pdf");
    writeFileSync(f, await r.body());
    return execFileSync("pdftotext", ["-layout", f, "-"]).toString();
  };
  const id = page.url().split("/").pop();
  const t = await pdf(`/api/documents/quotation/${id}`);
  for (const x of ["Quotation", "Grace Events", "Aso ebi sewing", "₦250,000", "₦258,000", "Acceptance", "Valid until"])
    expect(t).toContain(x);
  await page.goto("/home");
  await expect(page.getByText("Nothing recorded yet")).toBeVisible();
  await page.goto(`/quotations/${id}`);
  await page.getByRole("button", { name: "Customer accepted" }).click();
  await page.getByRole("button", { name: "Create invoice" }).click();
  await expect(page.getByText("No sale has been recorded yet")).toBeVisible();
  await page.getByRole("button", { name: "Issue invoice" }).click();
  await page.getByLabel(/paid anything/).fill("58000");
  await page.getByRole("button", { name: "Issue invoice and record sale" }).click();
  await expect(figure(page, "Balance due")).toHaveText("₦200,000");
  const inv = page.url().split("/").pop();
  await page.getByRole("link", { name: "Record payment" }).click();
  await page.getByLabel("How much did they pay?").fill("200k");
  await page.getByRole("button", { name: "Save payment" }).click();
  await expect(figure(page, "Balance due")).toHaveText("₦0");
  const u = await pdf(`/api/documents/invoice/${inv}`);
  expect(u).toContain("INV-");
  expect(u).toMatch(/Balance due\s+₦0/);
  await page.goto("/reports");
  await expect(figure(page, "Sales")).toContainText("₦240,000");
  await expect(figure(page, "Tax collected")).toHaveText("₦18,000");
  await expect(figure(page, "Total received")).toHaveText("₦258,000");
  await page.goto("/quotations");
  await expect(page.getByText("Invoiced").last()).toBeVisible();
});

test("Ask My Business answers from records, and drops an AI answer with an invented number", async ({ page }) => {
  await signUp(page);
  await addProduct(page, { name: "Wrapper", price: "8000", cost: "5000", stock: "20" });
  await page.goto("/record/sale");
  await page.getByLabel("What did you sell?").fill("Wrapper");
  await page.keyboard.press("Escape");
  await page.getByLabel("Quantity").fill("3");
  await page.getByRole("button", { name: "Save sale" }).click();
  await expect(page.getByRole("heading", { name: "Sale", exact: true })).toBeVisible();
  const ask = async (q: string) => {
    await page.getByLabel("Your question").fill(q);
    await page.getByRole("button", { name: "Ask", exact: true }).click();
  };
  await aiMode("liar");
  await page.goto("/ask");
  await ask("How did my business perform this month?");
  await expect(page.getByText(/recorded sales are ₦24,000.*estimated gross profit of ₦9,000/)).toBeVisible();
  await expect(page.getByText("9,999,999")).toHaveCount(0);
  await aiMode("good");
  await ask("Which product sells the most?");
  await expect(page.getByText("Here is the short version from your records.")).toBeVisible();
  await expect(page.getByText("₦24,000, 3 sold")).toBeVisible();
  await aiMode("down");
  await ask("How many wrappers are left?");
  await expect(page.getByText("You have 17 of Wrapper in stock")).toBeVisible();
});

test("one owner cannot open, change or download another owner's records", async ({ page, browser }) => {
  await signUp(page, "Private Shop");
  await page.goto("/record/debt");
  await page.getByRole("combobox", { name: "Customer" }).fill("Secret Customer");
  await page.keyboard.press("Escape");
  await page.getByLabel("How much do they owe?").fill("77,777");
  await page.getByRole("button", { name: "Save old debt" }).click();
  await expect(page.getByRole("heading", { name: "Old balance brought forward" })).toBeVisible();
  const txn = page.url().split("/").pop();
  await page.goto("/customers");
  await page.getByRole("link", { name: "Secret Customer" }).click();
  await expect(page.getByRole("heading", { name: "Secret Customer" })).toBeVisible();
  const cust = page.url().split("/").pop();
  const [doc] = await sql("select id from uploaded_documents where storage_path is not null limit 1");
  const [biz] = await sql("select id from businesses where name='Private Shop' order by created_at desc limit 1");
  const other = await browser.newContext({ viewport: { width: 390, height: 844 } }),
    p = await other.newPage();
  await signUp(p, "Nosy Shop");
  await other.addCookies([{ name: "bm_business", value: biz.id as string, url: "http://localhost:3100" }]);
  for (const u of [
    `/activity/${txn}`,
    `/customers/${cust}`,
    `/customers/${cust}/edit`,
    `/record/payment?correct=${txn}`,
  ]) {
    await p.goto(u);
    await expect(p.getByRole("heading", { name: "We could not find that" })).toBeVisible();
  }
  await p.goto("/home");
  await expect(p.getByRole("heading", { name: "Nosy Shop" })).toBeVisible();
  for (const u of ["/customers", "/debts", "/activity"]) {
    await p.goto(u);
    await expect(p.getByText("Secret Customer")).toHaveCount(0);
  }
  if (doc) expect((await p.request.get(`/api/files/${doc.id}`)).status()).toBe(404);
  expect(
    (
      await p.request.post("/api/scan", {
        headers: { origin: "https://evil.example" },
        multipart: { kind: "notebook" },
      })
    ).status(),
  ).toBe(403);
  await p.goto("/admin");
  await expect(p).toHaveURL(/home/);
  await other.close();
});

test("admin area, support replies and verified Paystack webhooks", async ({ page }) => {
  const email = await signUp(page, "Pro Shop");
  await page.goto("/support");
  await page.getByLabel("Subject").fill("Cannot find my page");
  await page.getByLabel("What do you need help with?").fill("Please help");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Waiting")).toBeVisible();
  const [b] = await sql("select id from businesses where name='Pro Shop' order by created_at desc limit 1");
  await sql(`insert into platform_admins (user_id) select id from profiles where email='${email}' returning 1`);
  await page.goto("/admin");
  await expect(figure(page, "Open support messages")).not.toHaveText("0");
  await page.goto("/admin/tickets");
  await page.getByLabel("Reply").first().fill("Open More, then Scan records.");
  await page.getByRole("button", { name: "Send reply" }).first().click();
  await toast(page, "Reply sent");
  await page.goto("/support");
  await expect(page.getByText("Open More, then Scan records.")).toBeVisible();
  for (const l of ["users", "businesses", "payments", "plans", "errors", "settings", "audit"]) {
    await page.goto(`/admin/${l}`);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.getByText("This page did not load")).toHaveCount(0);
  }
  await page.goto("/admin/plans");
  await page.getByLabel("Scans a month").first().fill("12");
  await page.getByRole("button", { name: "Save plan" }).first().click();
  await toast(page, "Plan saved");
  await page.goto("/billing");
  await expect(figure(page, "Scans this month")).toHaveText("0 of 12 used");
  const hook = (o: object, sig?: string) => {
    const raw = JSON.stringify(o);
    return page.request.post("/api/paystack/webhook", {
      data: raw,
      headers: {
        "content-type": "application/json",
        "x-paystack-signature": sig ?? createHmac("sha512", "sk_test_fake").update(raw).digest("hex"),
      },
    });
  };
  const ev = {
    event: "charge.success",
    data: {
      reference: `R${Date.now()}`,
      amount: 500000,
      currency: "NGN",
      metadata: { business_id: b.id, plan_code: "pro" },
      customer: { customer_code: "CUS_1" },
    },
  };
  expect((await hook(ev, "bad")).status()).toBe(401);
  await page.goto("/billing");
  await expect(page.getByText("Free plan")).toBeVisible();
  await page.getByRole("button", { name: "Pay for Pro" }).click();
  await expect(page.getByText("Your plan updates as soon as Paystack confirms")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Free plan" })).toBeVisible();
  expect(await (await hook(ev)).json()).toEqual({ result: "applied" });
  expect(await (await hook(ev)).json()).toEqual({ result: "duplicate" });
  await page.goto("/billing");
  await expect(page.getByRole("heading", { name: "Pro plan" })).toBeVisible();
});

test("every screen fits phone, tablet and desktop without errors", async ({ page }) => {
  test.setTimeout(300_000);
  const bad: string[] = [];
  page.on("pageerror", (e) => bad.push(`${page.url()}: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/404|Failed to load/.test(m.text())) bad.push(`${page.url()}: ${m.text()}`);
  });
  const email = await signUp(page, "Iya Basira Provisions and General Merchandise");
  await sql(`insert into platform_admins (user_id) select id from profiles where email='${email}' returning 1`);
  await addProduct(page, {
    name: "Extra long product name for a bag of premium parboiled rice",
    price: "1250000",
    cost: "1100000",
    stock: "3",
    low: "5",
  });
  await page.getByRole("link", { name: "Record sale" }).click();
  await page.getByRole("button", { name: "Nothing yet" }).click();
  await page.getByRole("combobox", { name: "Customer" }).fill("Oluwaseun Adebayo-Ogunlesi");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Save sale" }).click();
  await expect(page.getByText("Still owed")).toBeVisible();
  const t = page.url().split("3100")[1];
  const pages = [
    "/home",
    "/activity",
    t,
    "/record",
    "/record/sale",
    "/record/expense",
    "/customers",
    "/customers/new",
    "/debts",
    "/inventory",
    "/inventory/new",
    "/suppliers",
    "/scan",
    "/import",
    "/export",
    "/reports",
    "/health",
    "/ask",
    "/quotations",
    "/quotations/new",
    "/invoices",
    "/invoices/new",
    "/goals",
    "/alerts",
    "/follow-ups",
    "/settings",
    "/billing",
    "/support",
    "/more",
    "/admin",
    "/admin/users",
    "/onboarding",
    "/onboarding/records",
    "/",
    "/login",
  ];
  for (const w of [360, 820, 1366]) {
    await page.setViewportSize({ width: w, height: 800 });
    for (const p of pages) {
      await page.goto(p);
      await expect(page.locator("h1").first()).toBeVisible();
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      if (over > 0) bad.push(`${p} at ${w}px is ${over}px too wide`);
      const unnamed = await page.evaluate(() =>
        [...document.querySelectorAll("button,a,input:not([type=hidden]),select,textarea")]
          .filter((e) => {
            const x = e as HTMLInputElement;
            return !(x.getAttribute("aria-label") || x.textContent?.trim() || x.labels?.length || x.title);
          })
          .map((e) => e.outerHTML.slice(0, 80)),
      );
      if (unnamed.length) bad.push(`${p}: no accessible name: ${unnamed[0]}`);
    }
  }
  expect(bad).toEqual([]);
});
