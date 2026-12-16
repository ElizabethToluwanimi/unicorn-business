import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Empty, PageHead } from "@/components/ui/basics";
import { plural } from "@/lib/format";
import { must, requireBusiness } from "@/lib/session";
export const metadata: Metadata = { title: "Import details" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    c = await requireBusiness();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: b } = await c.db
    .from("import_batches")
    .select("*")
    .eq("id", id)
    .eq("business_id", c.business.id)
    .maybeSingle();
  if (!b) notFound();
  const rows = must(
    await c.db
      .from("import_rows")
      .select("id,row_number,status,error,data,transaction_id")
      .eq("batch_id", id)
      .eq("business_id", c.business.id)
      .order("status")
      .order("row_number")
      .limit(500),
  ) as {
    id: string;
    row_number: number;
    status: "imported" | "duplicate" | "failed";
    error: string | null;
    data: Record<string, unknown>;
    transaction_id: string | null;
  }[];
  const tone = { imported: "good", duplicate: "neutral", failed: "bad" } as const,
    label = { imported: "Imported", duplicate: "Skipped", failed: "Failed" };
  const order = [...rows].sort((a, z) => Number(z.status === "failed") - Number(a.status === "failed"));
  return (
    <>
      <PageHead
        title={b.file_name}
        back={{ href: "/import", label: "Import" }}
        sub={`${plural(b.imported_rows, "row")} imported, ${b.duplicate_rows} skipped, ${b.failed_rows} failed`}
      />
      {b.failed_rows > 0 && (
        <p className="text-muted mb-4">
          Fix the failed rows in your file and import it again. Rows already imported will be skipped.
        </p>
      )}
      {order.length ? (
        <ul className="book">
          {order.map((r) => (
            <li key={r.id} className="border-line border-b px-4 py-3 last:border-0">
              <p className="flex flex-wrap items-center gap-2">
                <strong>Row {r.row_number}</strong>
                <Badge tone={tone[r.status]}>{label[r.status]}</Badge>
                {r.transaction_id && (
                  <Link className="text-link text-sm font-semibold" href={`/activity/${r.transaction_id}`}>
                    Open record
                  </Link>
                )}
              </p>
              {r.error && <p className="mt-0.5">{r.error}</p>}
              <p className="text-muted mt-0.5 truncate text-sm">
                {Object.entries(r.data)
                  .filter(([, v]) => v !== "" && v !== null && typeof v !== "object")
                  .map(([k, v]) => `${k}: ${v}`)
                  .join(", ")}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="No rows" />
      )}
    </>
  );
}
