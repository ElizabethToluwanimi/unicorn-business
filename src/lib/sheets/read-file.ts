import "server-only";
import ExcelJS from "exceljs";
import Papa from "papaparse";
export type Sheet = { name: string; headers: string[]; rows: string[][] };
export const MAX_ROWS = 2000;
const cell = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("result" in v) return cell(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("text" in v) return String(v.text);
    return "";
  }
  return String(v);
};
/** The header is the first row with at least two filled cells, so a title above the table does not matter. */
function shape(name: string, grid: string[][]): Sheet | null {
  const h = grid.findIndex((r) => r.filter((c) => c.trim()).length >= 2);
  if (h < 0) return null;
  const w = Math.min(60, Math.max(...grid.slice(h).map((r) => r.length)));
  return {
    name,
    headers: Array.from({ length: w }, (_, i) => (grid[h][i] ?? "").trim()),
    rows: grid.slice(h + 1).map((r) => Array.from({ length: w }, (_, i) => r[i] ?? "")),
  };
}
export async function readSpreadsheet(buf: Buffer, fileName: string): Promise<Sheet[]> {
  let sheets: (Sheet | null)[];
  if (/\.xlsx$/i.test(fileName)) {
    if (buf.subarray(0, 2).toString() !== "PK")
      throw new Error("This is not a valid .xlsx file. Open it in Excel and save it again as .xlsx or .csv.");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    sheets = wb.worksheets
      .filter((s) => s.state === "visible")
      .map((s) => {
        const g: string[][] = [];
        for (let r = 1; r <= Math.min(s.rowCount, MAX_ROWS + 50); r++) {
          const v = (s.getRow(r).values ?? []) as ExcelJS.CellValue[];
          g.push(Array.from({ length: Math.max(0, v.length - 1) }, (_, i) => cell(v[i + 1])));
        }
        return shape(s.name, g);
      });
  } else if (/\.csv$/i.test(fileName))
    sheets = [
      shape(fileName, Papa.parse<string[]>(buf.toString("utf8").replace(/^﻿/, ""), { skipEmptyLines: false }).data),
    ];
  else throw new Error("Choose an .xlsx or .csv file.");
  const ok = sheets.filter((s): s is Sheet => !!s && s.rows.some((r) => r.some((c) => c.trim())));
  if (!ok.length) throw new Error("No table was found in this file. Check that the first row has column names.");
  if (ok.some((s) => s.rows.length > MAX_ROWS))
    throw new Error(`This file has more than ${MAX_ROWS.toLocaleString()} rows. Split it and import each part.`);
  return ok;
}
