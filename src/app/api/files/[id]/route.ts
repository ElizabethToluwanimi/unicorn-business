import { NextResponse, type NextRequest } from "next/server";
import { apiContext, bad } from "@/lib/api";
// Streams a private file after row-level security has agreed that this person may see it. "logo" is the business logo.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await apiContext(request);
  if (c instanceof NextResponse) return c;
  const { id } = await params;
  let bucket = "documents",
    path: string | null = null;
  if (id === "logo") {
    bucket = "logos";
    path = c.business.logo_path;
  } else if (/^[0-9a-f-]{36}$/i.test(id))
    path =
      (
        await c.db
          .from("uploaded_documents")
          .select("storage_path")
          .eq("id", id)
          .eq("business_id", c.business.id)
          .maybeSingle()
      ).data?.storage_path ?? null;
  if (!path) return bad("That file was not found.", 404);
  const { data, error } = await c.db.storage.from(bucket).download(path);
  if (error) return bad("The file could not be opened. Try again.", 502);
  const ext = path.split(".").pop()!;
  const mime =
    { jpg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" }[ext] ??
    "application/octet-stream";
  return new NextResponse(data, {
    headers: {
      "content-type": mime,
      "cache-control": "private, max-age=3600",
      "content-disposition": "inline",
      "x-content-type-options": "nosniff",
    },
  });
}
