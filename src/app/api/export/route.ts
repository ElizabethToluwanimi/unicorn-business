import { NextResponse, type NextRequest } from "next/server";
import { apiContext, bad, limited } from "@/lib/api";
import { isDate } from "@/lib/periods";
import { buildCsv, buildWorkbook, SHEETS, type ExportData, type SheetKey } from "@/lib/sheets/export";
import { logError } from "@/lib/log";
export const maxDuration = 60;
// Never limited by plan: owners can always take their own records.
export async function GET(request: NextRequest) {
  const c = await apiContext(request);
  if (c instanceof NextResponse) return c;
  const q = request.nextUrl.searchParams,
    from = q.get("from"),
    to = q.get("to"),
    what = q.get("what") ?? "all",
    csv = q.get("format") === "csv";
  if (!isDate(from) || !isDate(to) || from > to) return bad("Choose a valid date range.");
  if (what !== "all" && !(what in SHEETS)) return bad("Choose what to download.");
  if (csv && what === "all") return bad("A CSV file holds one table. Choose which one.");
  if (await limited(c, "export", 30, 600))
    return bad("Too many downloads at once. Wait a few minutes and try again.", 429);
  const { data, error } = await c.db.rpc("export_data", { b: c.business.id, f: from, t: to });
  if (error) {
    await logError(c.db, "export", error.message);
    return bad("The file could not be made. Try again.", 500);
  }
  const slug =
    c.business.name
      .normalize("NFKD")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "BizMind";
  const name = `${slug}-${what === "all" ? "records" : what}-${from}-to-${to}.${csv ? "csv" : "xlsx"}`;
  const key = what === "all" ? undefined : (what as SheetKey);
  const body = csv
    ? Buffer.from(buildCsv(data as ExportData, key!), "utf8")
    : await buildWorkbook(data as ExportData, key);
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "content-type": csv
        ? "text/csv; charset=utf-8"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
    },
  });
}
