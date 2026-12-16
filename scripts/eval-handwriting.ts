// Measures how well the connected AI service reads real notebook pages, before you trust it with customers.
//   1. Put photos in eval/handwriting/, e.g. page1.jpg
//   2. Beside each, write what it should say: page1.json = { "records": [{ "kind": "sale", "customer_name": "Sarah", "total": 60000, "amount_paid": 40000 }] }
//   3. GEMINI_API_KEY=... npm run eval:handwriting      (or OPENAI_API_KEY=...)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { todayIn } from "../src/lib/periods";
import { readDocument } from "../src/lib/scan/read-document";
import { review, type Extraction } from "../src/lib/scan/extraction";

const dir = path.resolve("eval/handwriting");
const FIELDS = ["kind", "date", "customer_name", "total", "amount_paid", "amount", "category"] as const;
const same = (a: unknown, b: unknown) =>
  typeof a === "string" && typeof b === "string" ? a.trim().toLowerCase() === b.trim().toLowerCase() : a === b;

const photos = existsSync(dir) ? readdirSync(dir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)) : [];
if (!photos.length) {
  console.error(`No photos in ${dir}. See the notes at the top of this file.`);
  process.exit(1);
}
let right = 0,
  wrong = 0,
  invented = 0,
  missed = 0,
  money = 0,
  moneyRight = 0,
  flaggedWrong = 0;
for (const f of photos) {
  const expected = JSON.parse(readFileSync(path.join(dir, f.replace(/\.\w+$/, ".json")), "utf8"))
    .records as Partial<Extraction>[];
  const ext = path.extname(f).slice(1).toLowerCase();
  const r = await readDocument("notebook", todayIn(), {
    file: {
      mime: ext === "jpg" ? "image/jpeg" : `image/${ext}`,
      base64: readFileSync(path.join(dir, f)).toString("base64"),
    },
  });
  console.log(`\n${f}: expected ${expected.length} records, found ${r.records.length} (${r.provider}/${r.model})`);
  missed += Math.max(0, expected.length - r.records.length);
  invented += Math.max(0, r.records.length - expected.length);
  expected.forEach((e, i) => {
    if (!r.records[i]) return;
    const { data, issues } = review(r.records[i], todayIn());
    for (const k of FIELDS) {
      if (!(k in e)) continue;
      const ok = same(data[k] ?? null, e[k] ?? null);
      if (ok) right++;
      else {
        wrong++;
        const flagged = r.records[i].confidence < 0.8 || issues.length > 0;
        if (flagged) flaggedWrong++;
        console.log(
          `  record ${i + 1} ${k}: wrote ${JSON.stringify(e[k])}, read ${JSON.stringify(data[k])}${flagged ? " (flagged for review)" : "  <-- NOT FLAGGED"}`,
        );
      }
      if (["total", "amount_paid", "amount"].includes(k)) {
        money++;
        if (ok) moneyRight++;
      }
    }
  });
}
const pc = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "n/a");
console.log(
  `\nFields read correctly: ${pc(right, right + wrong)}\nAmounts read correctly: ${pc(moneyRight, money)}\nMistakes that were flagged for review: ${pc(flaggedWrong, wrong)}\nRecords missed: ${missed}. Extra records: ${invented}.`,
);
