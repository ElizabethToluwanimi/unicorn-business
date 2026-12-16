import { NextResponse, type NextRequest } from "next/server";
import { apiContext, bad } from "@/lib/api";
import { renderPdf } from "@/lib/docs/pdf";
import { logError } from "@/lib/log";
export const maxDuration = 60;
export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const c = await apiContext(request);
  if (c instanceof NextResponse) return c;
  const { kind, id } = await params;
  if ((kind !== "quotation" && kind !== "invoice") || !/^[0-9a-f-]{36}$/i.test(id))
    return bad("That document was not found.", 404);
  const quote = kind === "quotation";
  const [{ data: doc }, { data: items }] = await Promise.all([
    c.db
      .from(quote ? "quotations" : "invoice_list")
      .select("*")
      .eq("id", id)
      .eq("business_id", c.business.id)
      .maybeSingle(),
    c.db
      .from(quote ? "quotation_items" : "invoice_items")
      .select("*")
      .eq(quote ? "quotation_id" : "invoice_id", id)
      .order("position"),
  ]);
  if (!doc) return bad("That document was not found.", 404);
  let logo = null;
  if (c.business.logo_path) {
    const { data } = await c.db.storage.from("logos").download(c.business.logo_path);
    if (data)
      logo = {
        data: Buffer.from(await data.arrayBuffer()),
        format: c.business.logo_path.endsWith("png") ? ("png" as const) : ("jpg" as const),
      };
  }
  try {
    const pdf = await renderPdf({ kind, doc, items: items ?? [], business: c.business, logo });
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `${request.nextUrl.searchParams.has("download") ? "attachment" : "inline"}; filename="${doc.number}.pdf"`,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    await logError(c.db, "pdf", (e as Error).message);
    return bad("The PDF could not be made. Try again.", 500);
  }
}
