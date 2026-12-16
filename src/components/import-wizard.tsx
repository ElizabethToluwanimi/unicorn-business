"use client";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { commitImport } from "@/app/actions/import";
import { date as fmtDate, money, plural } from "@/lib/format";
import {
  autoMap,
  FIELDS,
  FIELDS_FOR,
  mapRows,
  REQUIRED,
  type Field,
  type ImportKind,
  type Mapping,
} from "@/lib/sheets/import";
import type { Sheet } from "@/lib/sheets/read-file";
import { Badge, Card, Figures, Notice } from "./ui/basics";
import { Button } from "./ui/button";
import { SelectField } from "./ui/field";
type Parsed = {
  sheets: Sheet[];
  sha256: string;
  name: string;
  before: { created_at: string; imported_rows: number } | null;
};
const KINDS: [ImportKind, string][] = [
  ["sale", "Sales"],
  ["expense", "Expenses"],
  ["customer_payment", "Payments from customers"],
  ["debt", "Debts customers owe"],
  ["product", "Products and stock"],
  ["mixed", "A mix, with a type column"],
];
export function ImportWizard({ today, currency }: { today: string; currency: string }) {
  const ref = useRef<HTMLInputElement>(null),
    [file, setFile] = useState<Parsed | null>(null),
    [sheet, setSheet] = useState(0),
    [kind, setKind] = useState<ImportKind>("sale"),
    [mapping, setMapping] = useState<Mapping>({}),
    [dateOrder, setOrder] = useState<"dmy" | "mdy">("dmy"),
    [assumePaid, setPaid] = useState(false),
    [adjustStock, setAdjust] = useState(false),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState<string | null>(null),
    [done, setDone] = useState<{ imported: number; duplicates: number; failed: number; batch_id: string } | null>(null);
  const s = file?.sheets[sheet];
  const choose = (f: Parsed, n: number, k: ImportKind) => {
    setSheet(n);
    setKind(k);
    setMapping(autoMap(f.sheets[n].headers, k));
  };
  const rows = useMemo(
    () => (s ? mapRows(s.headers, s.rows, { kind, mapping, dateOrder, assumePaid, today }) : []),
    [s, kind, mapping, dateOrder, assumePaid, today],
  );
  const bad = rows.filter((r) => r.error),
    good = rows.length - bad.length,
    missing = REQUIRED[kind].filter((g) => g.every((f) => mapping[f] === undefined));
  const upload = async (f: File) => {
    setBusy(true);
    setErr(null);
    setDone(null);
    try {
      const body = new FormData();
      body.set("file", f);
      const r = await fetch("/api/import/parse", { method: "POST", body }),
        j = await r.json();
      if (!r.ok) setErr(j.error);
      else {
        const h = j.sheets[0].headers.join(" ").toLowerCase();
        const k: ImportKind =
          /\btype\b/.test(h) && /date/.test(h)
            ? "mixed"
            : /cost|selling|stock/.test(h) && !/date/.test(h)
              ? "product"
              : /expense|category/.test(h) && !/customer|qty|quantity/.test(h)
                ? "expense"
                : "sale";
        setFile(j);
        choose(j, 0, k);
      }
    } catch {
      setErr("The upload did not finish. Check your connection and try again.");
    }
    setBusy(false);
  };
  const commit = async () => {
    if (!file || !s) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await commitImport({
        name: file.name,
        sha256: file.sha256,
        headers: s.headers,
        rows: s.rows,
        kind,
        mapping,
        dateOrder,
        assumePaid,
        adjustStock,
      });
      if (r.ok) setDone(r.data);
      else setErr(r.error);
    } catch {
      setErr(
        "The connection dropped. Check the import history below before trying again. Rows that were saved will not be saved twice.",
      );
    }
    setBusy(false);
  };
  if (done)
    return (
      <Card>
        <h2 className="text-xl font-bold">
          {done.imported ? `${plural(done.imported, "record")} imported` : "Nothing new was imported"}
        </h2>
        <Figures
          currency={currency}
          rows={[
            { label: "Imported", value: String(done.imported), tone: "good" },
            { label: "Already imported before", value: String(done.duplicates) },
            { label: "Could not be imported", value: String(done.failed), tone: done.failed ? "bad" : undefined },
          ]}
        />
        <div className="mt-4 flex flex-wrap gap-2">
          {done.failed > 0 && (
            <Button asChild variant="outline">
              <Link href={`/import/${done.batch_id}`}>See what failed</Link>
            </Button>
          )}
          <Button asChild>
            <Link href={kind === "product" ? "/inventory" : "/activity"}>
              {kind === "product" ? "Open inventory" : "See the records"}
            </Link>
          </Button>
          <Button
            variant="quiet"
            onClick={() => {
              setDone(null);
              setFile(null);
            }}
          >
            Import another file
          </Button>
        </div>
      </Card>
    );
  return (
    <div className="space-y-5">
      <Card>
        <input
          ref={ref}
          type="file"
          accept=".xlsx,.csv"
          className="sr-only"
          tabIndex={-1}
          aria-label="Spreadsheet file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void upload(f);
          }}
        />
        {file ? (
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 truncate font-semibold">
              <FileSpreadsheet className="text-good mr-2 inline size-5" aria-hidden />
              {file.name}
            </p>
            <Button size="sm" variant="outline" busy={busy} onClick={() => ref.current?.click()}>
              Change file
            </Button>
          </div>
        ) : (
          <div className="text-center">
            <FileSpreadsheet className="text-navy mx-auto mb-3 size-9" aria-hidden />
            <Button busy={busy} onClick={() => ref.current?.click()}>
              Choose an Excel or CSV file
            </Button>
            <p className="text-muted mt-3 text-sm">
              The first row should have column names, like Date, Customer, Amount. Up to 2,000 rows.
            </p>
          </div>
        )}
        {err && (
          <Notice tone="bad" className="mt-4">
            {err}
          </Notice>
        )}
        {file?.before && (
          <Notice tone="warn" className="mt-4">
            You imported this exact file on {fmtDate(file.before.created_at)}. Rows that were saved then will be
            skipped.
          </Notice>
        )}
      </Card>
      {s && file && (
        <>
          <Card className="space-y-4">
            <h2 className="text-lg font-bold">Match the columns</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {file.sheets.length > 1 && (
                <SelectField
                  label="Worksheet"
                  value={sheet}
                  onChange={(e) => choose(file, Number(e.target.value), kind)}
                >
                  {file.sheets.map((x, i) => (
                    <option key={x.name} value={i}>
                      {x.name} ({x.rows.length} rows)
                    </option>
                  ))}
                </SelectField>
              )}
              <SelectField
                label="What is in this sheet?"
                value={kind}
                onChange={(e) => choose(file, sheet, e.target.value as ImportKind)}
              >
                {KINDS.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </SelectField>
            </div>
            <div className="border-line grid gap-3 border-t pt-4 sm:grid-cols-2">
              {FIELDS_FOR[kind].map((f: Field) => {
                const need = REQUIRED[kind].find((g) => g.includes(f));
                return (
                  <SelectField
                    key={f}
                    label={FIELDS[f]}
                    optional={!need}
                    value={mapping[f] ?? ""}
                    error={
                      need && need.every((x) => mapping[x] === undefined)
                        ? need.length > 1
                          ? "Choose this or the other price column."
                          : "Choose a column."
                        : null
                    }
                    onChange={(e) =>
                      setMapping((m) => {
                        const n = { ...m };
                        if (e.target.value === "") delete n[f];
                        else n[f] = Number(e.target.value);
                        return n;
                      })
                    }
                  >
                    <option value="">Not in this file</option>
                    {s.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Column ${i + 1}`}
                        {s.rows[0]?.[i] ? `, e.g. ${s.rows[0][i].slice(0, 24)}` : ""}
                      </option>
                    ))}
                  </SelectField>
                );
              })}
            </div>
            {kind !== "product" && (
              <SelectField
                label="How are dates written?"
                value={dateOrder}
                onChange={(e) => setOrder(e.target.value as "dmy")}
              >
                <option value="dmy">Day first: 5/9 is 5 September</option>
                <option value="mdy">Month first: 5/9 is 9 May</option>
              </SelectField>
            )}
            {(kind === "sale" || kind === "mixed") && (
              <div className="space-y-1">
                {[
                  [
                    assumePaid,
                    setPaid,
                    "Treat sales with no payment amount as fully paid",
                    "Only tick this if you know they were paid.",
                  ],
                  [
                    adjustStock,
                    setAdjust,
                    "Take these sales out of my current stock",
                    "Leave this off for past sales.",
                  ],
                ].map(([v, f, t, d]) => (
                  <label key={t as string} className="flex min-h-11 items-start gap-3 py-1.5">
                    <input
                      type="checkbox"
                      className="accent-navy mt-0.5 size-5"
                      checked={v as boolean}
                      onChange={(e) => (f as (b: boolean) => void)(e.target.checked)}
                    />
                    <span>
                      <span className="font-semibold">{t as string}</span>
                      <span className="text-muted block text-sm">{d as string}</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </Card>
          <Card>
            <h2 className="text-lg font-bold">Check before importing</h2>
            {missing.length ? (
              <Notice tone="warn" className="mt-3">
                Match the marked columns to see a preview.
              </Notice>
            ) : (
              <>
                <p className="mt-1 mb-3">
                  <strong className="text-good">{plural(good, "row")} ready</strong>
                  {bad.length > 0 && (
                    <>
                      , <strong className="text-bad">{plural(bad.length, "row")} with problems</strong>
                    </>
                  )}
                  . Rows with problems are left out and listed so you can fix them.
                </p>
                <div className="border-line max-h-[26rem] overflow-auto rounded-lg border">
                  <table className="w-full min-w-[38rem] text-left text-sm">
                    <thead className="bg-page sticky top-0">
                      <tr>
                        {["Row", "Date", "What", "Who", "Amount", "Paid", ""].map((h, i) => (
                          <th key={i} className="px-3 py-2 font-semibold">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {[...bad, ...rows.filter((r) => !r.error)].slice(0, 60).map((r) => {
                        const x = r.record as {
                          date?: string;
                          customer_name?: string;
                          items?: { description: string; quantity: number; line_total: number }[];
                          amount?: number;
                          amount_paid?: number;
                          category?: string;
                          name?: string;
                          selling_price?: number;
                        };
                        return (
                          <tr key={r.row_number} className="border-line border-t align-top">
                            <td className="text-muted px-3 py-2">{r.row_number}</td>
                            {r.error ? (
                              <td colSpan={6} className="px-3 py-2">
                                <Badge tone="bad">Problem</Badge> {r.error}
                              </td>
                            ) : (
                              <>
                                <td className="px-3 py-2 whitespace-nowrap">{fmtDate(x.date)}</td>
                                <td className="px-3 py-2">
                                  {x.items
                                    ? `${x.items[0].quantity} ${x.items[0].description}`
                                    : (x.name ?? x.category ?? r.kind?.replace("_", " "))}
                                </td>
                                <td className="px-3 py-2">{x.customer_name ?? ""}</td>
                                <td className="px-3 py-2 whitespace-nowrap">
                                  {money(x.items?.[0].line_total ?? x.amount ?? x.selling_price, currency)}
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap">
                                  {x.items ? money(x.amount_paid, currency) : ""}
                                </td>
                                <td />
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {rows.length > 60 && (
                  <p className="text-muted mt-2 text-sm">Showing 60 of {rows.length} rows, problems first.</p>
                )}
                <Button className="mt-4 w-full" busy={busy} disabled={!good} onClick={() => void commit()}>
                  Import {plural(good, "row")}
                </Button>
              </>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
