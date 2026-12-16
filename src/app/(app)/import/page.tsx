import type { Metadata } from "next";
import { ImportWizard } from "@/components/import-wizard";
import { ListRow } from "@/components/search-bar";
import { Empty, PageHead, Section } from "@/components/ui/basics";
import { date, plural } from "@/lib/format";
import { must, requireBusiness } from "@/lib/session";
export const metadata: Metadata = { title: "Import a spreadsheet" };
export default async function Page() {
  const c = await requireBusiness();
  if (!c.canManage)
    return (
      <>
        <PageHead title="Import a spreadsheet" />
        <Empty title="Only the owner or a manager can import records" />
      </>
    );
  const h = must(
    await c.db
      .from("import_batches")
      .select("*")
      .eq("business_id", c.business.id)
      .order("created_at", { ascending: false })
      .limit(30),
  ) as {
    id: string;
    file_name: string;
    created_at: string;
    imported_rows: number;
    duplicate_rows: number;
    failed_rows: number;
  }[];
  return (
    <>
      <PageHead title="Import a spreadsheet" sub="Bring in sales, expenses, debts or products from Excel or CSV." />
      <ImportWizard today={c.today} currency={c.business.currency} />
      {h.length > 0 && (
        <Section title="Import history">
          <ul className="book">
            {h.map((b) => (
              <ListRow
                key={b.id}
                href={`/import/${b.id}`}
                title={b.file_name}
                note={`${date(b.created_at)}. ${plural(b.imported_rows, "row")} imported${b.duplicate_rows ? `, ${b.duplicate_rows} skipped` : ""}${b.failed_rows ? `, ${b.failed_rows} failed` : ""}`}
              />
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
