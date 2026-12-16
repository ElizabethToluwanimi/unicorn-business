import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { apiContext, bad, limited } from "@/lib/api";
import { readSpreadsheet } from "@/lib/sheets/read-file";
export const maxDuration = 60;
export async function POST(request: NextRequest) {
  const c = await apiContext(request);
  if (c instanceof NextResponse) return c;
  if (!c.canManage) return bad("Only the owner or a manager can import records.", 403);
  if (await limited(c, "import", 20, 600)) return bad("Too many files at once. Wait a few minutes and try again.", 429);
  let f: FormDataEntryValue | null;
  try {
    f = (await request.formData()).get("file");
  } catch {
    return bad("The upload was interrupted. Try again.");
  }
  if (!(f instanceof File) || !f.size) return bad("Choose a file first.");
  if (f.size > 4_194_304) return bad("This file is over 4 MB. Split it and import each part.", 413);
  const buf = Buffer.from(await f.arrayBuffer()),
    sha256 = createHash("sha256").update(buf).digest("hex");
  try {
    const sheets = await readSpreadsheet(buf, f.name);
    const { data: before } = await c.db
      .from("import_batches")
      .select("created_at,imported_rows")
      .eq("business_id", c.business.id)
      .eq("file_sha256", sha256)
      .order("created_at", { ascending: false })
      .limit(1);
    return NextResponse.json({ sheets, sha256, name: f.name, before: before?.[0] ?? null });
  } catch (e) {
    const m = (e as Error).message;
    return bad(
      /^(This|No table|Choose)/.test(m)
        ? m
        : "This file could not be opened. Save it again as .xlsx or .csv and try once more.",
      422,
    );
  }
}
