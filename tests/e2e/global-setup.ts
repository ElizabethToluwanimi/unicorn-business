import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { ANON, SERVICE, startStandin } from "../support/supabase-standin.mjs";
// Starts: real Postgres + migrations, the Supabase stand-in, a scripted AI and Paystack, and the production build of the app.
export default async function setup() {
  const sb = await startStandin(54321);
  const ai = { mode: "good" as string, calls: [] as string[] };
  const rec = (o: object) => ({
    kind: "unknown",
    date: null,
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
    source_text: "",
    confidence: 0.95,
    uncertain_fields: [],
    ...o,
  });
  const fake = createServer((q, r) => {
    let b = "";
    q.on("data", (d) => (b += d));
    q.on("end", () => {
      if (q.url === "/mode") {
        ai.mode = b;
        return r.end("ok");
      }
      if (q.url === "/calls") return r.end(JSON.stringify(ai.calls));
      r.setHeader("content-type", "application/json");
      if (q.url === "/transaction/initialize") {
        ai.calls.push(b);
        return r.end(
          JSON.stringify({
            status: true,
            data: { authorization_url: "http://localhost:3100/billing?paid=1", reference: "r1" },
          }),
        );
      }
      ai.calls.push(b);
      if (ai.mode === "down") {
        r.statusCode = 503;
        return r.end("{}");
      }
      let text: string;
      if (b.includes("You explain a small Nigerian shop"))
        text =
          ai.mode === "liar"
            ? "You made ₦9,999,999 this month. Well done!"
            : "Here is the short version from your records. Keep recording every day.";
      else if (b.includes("You sort a shop owner")) text = '{"intent":"sales","period":"month","category":null}';
      else if (ai.mode === "unreadable") text = '{"readable":false,"transcription":"","records":[]}';
      else if (b.includes("the business is the buyer"))
        text = JSON.stringify({
          readable: true,
          transcription: "Balogun Stores\nThread 5 x 1,500",
          merchant: "Balogun Stores",
          tax: null,
          records: [
            rec({
              kind: "stock_purchase",
              date: "2026-01-05",
              items: [{ description: "Thread", quantity: 5, unit_price: 1500, line_total: 7500 }],
              total: 7500,
              amount_paid: 7500,
              source_text: "Thread 5 x 1,500",
            }),
          ],
        });
      else
        text = JSON.stringify({
          readable: true,
          transcription: "Jan 4\nBisi 3 gowns 90k paid 50k\nfuel 6k\nMr Ojo ... 12k",
          records: [
            rec({
              kind: "sale",
              date: "2026-01-04",
              customer_name: "Bisi",
              items: [{ description: "gowns", quantity: 3, unit_price: null, line_total: 90000 }],
              total: 90000,
              amount_paid: 50000,
              source_text: "Bisi 3 gowns 90k paid 50k",
            }),
            rec({ kind: "expense", date: "2026-01-04", amount: 6000, category: "Electricity", source_text: "fuel 6k" }),
            rec({
              kind: "unknown",
              date: "2026-01-04",
              customer_name: "Mr Ojo",
              amount: 12000,
              confidence: 0.3,
              uncertain_fields: ["amount"],
              source_text: "Mr Ojo ... 12k",
            }),
          ],
        });
      r.end(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text }] } }],
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
        }),
      );
    });
  });
  fake.listen(54400, "127.0.0.1");
  await once(fake, "listening");
  const app = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", "3100"], {
    stdio: ["ignore", "pipe", "inherit"],
    env: {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: sb.url,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON,
      SUPABASE_SERVICE_ROLE_KEY: SERVICE,
      NEXT_PUBLIC_SITE_URL: "http://localhost:3100",
      ALLOW_HTTP: "1",
      GEMINI_API_KEY: "test",
      GEMINI_BASE_URL: "http://127.0.0.1:54400",
      PAYSTACK_SECRET_KEY: "sk_test_fake",
      PAYSTACK_BASE_URL: "http://127.0.0.1:54400",
    },
  });
  for (let i = 0; ; i++) {
    try {
      if ((await fetch("http://localhost:3100/login")).ok) break;
    } catch {
      /* starting */
    }
    if (i > 60) {
      app.kill();
      fake.close();
      await sb.stop();
      throw new Error("The app did not start. Run npm run build:e2e first.");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return async () => {
    app.kill();
    fake.close();
    await sb.stop();
  };
}
