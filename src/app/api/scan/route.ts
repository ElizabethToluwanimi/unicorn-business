import { createHash, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { apiContext, bad, limited, sniff } from "@/lib/api";
import { logError } from "@/lib/log";
// Stores the original first. Reading it is a separate step, so a failed read never loses the file.
export async function POST(request: NextRequest) {
  const c = await apiContext(request);
  if (c instanceof NextResponse) return c;
  if (await limited(c, "upload", 60, 600))
    return bad("That is a lot of uploads at once. Wait a few minutes and continue.", 429);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return bad("The upload was interrupted. Try again.");
  }
  const file = form.get("file"),
    kind = form.get("kind") === "receipt" ? "receipt" : "notebook";
  if (!(file instanceof File) || !file.size) return bad("Choose a file first.");
  if (file.size > 4_194_304) return bad("This file is over 4 MB. Use a smaller photo or PDF.", 413);
  const buf = Buffer.from(await file.arrayBuffer()),
    mime = sniff(buf);
  if (!mime) return bad("Use a JPG, PNG or WebP photo, or a PDF.", 415);
  const sha256 = createHash("sha256").update(buf).digest("hex"),
    b = c.business.id;
  const { data: seen } = await c.db
    .from("uploaded_documents")
    .select("id")
    .eq("business_id", b)
    .eq("sha256", sha256)
    .maybeSingle();
  if (seen) return NextResponse.json({ id: seen.id, existing: true });
  const path = `${b}/${randomUUID()}.${{ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" }[mime]}`;
  const up = await c.db.storage.from("documents").upload(path, buf, { contentType: mime });
  if (up.error) {
    await logError(c.db, "upload", up.error.message);
    return bad("The file did not save. Try again.", 502);
  }
  const { data, error } = await c.db
    .from("uploaded_documents")
    .insert({
      business_id: b,
      kind,
      storage_path: path,
      file_name: file.name.slice(0, 255),
      mime_type: mime,
      size_bytes: buf.length,
      sha256,
      status: form.get("attach") ? "done" : "uploaded",
      created_by: c.user.id,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") {
      const { data: d } = await c.db
        .from("uploaded_documents")
        .select("id")
        .eq("business_id", b)
        .eq("sha256", sha256)
        .maybeSingle();
      if (d) return NextResponse.json({ id: d.id, existing: true });
    }
    await logError(c.db, "upload", error.message);
    return bad("The file did not save. Try again.", 500);
  }
  return NextResponse.json({ id: data.id });
}
