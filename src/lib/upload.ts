import type { Result } from "./types";
/** Shrinks phone photos before upload: handwriting stays readable and it uses far less data. */
async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) return file;
  try {
    const img = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, 2200 / Math.max(img.width, img.height));
    if (k === 1 && file.size < 1_500_000 && file.type !== "image/webp") return file;
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    img.close();
    return (await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85))) ?? file;
  } catch {
    return file;
  }
}
export async function uploadDocument(
  file: File,
  kind: "notebook" | "receipt",
  read = true,
): Promise<Result<{ id: string; existing?: boolean }>> {
  const body = new FormData();
  const b = await shrink(file);
  if (b.size > 4_000_000) return { ok: false, error: "This file is over 4 MB. Use a smaller photo or PDF." };
  body.set("file", b, file.name);
  body.set("kind", kind);
  if (!read) body.set("attach", "1");
  try {
    const r = await fetch("/api/scan", { method: "POST", body });
    const j = await r.json();
    return r.ok
      ? { ok: true, data: j }
      : { ok: false, error: j.error ?? "The upload did not work. Try again.", code: j.code };
  } catch {
    return { ok: false, error: "The upload did not finish. Check your connection and try again.", code: "NETWORK" };
  }
}
