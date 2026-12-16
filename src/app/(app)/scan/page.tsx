import type { Metadata } from "next";
import { Capture } from "@/components/scan/capture";
import { ListRow } from "@/components/search-bar";
import { Badge, Empty, PageHead, Section } from "@/components/ui/basics";
import { providers } from "@/lib/ai/provider";
import { first, type Query } from "@/lib/data";
import { plural } from "@/lib/format";
import { quota } from "@/lib/scan/process";
import { must, requireBusiness } from "@/lib/session";
export const metadata: Metadata = { title: "Scan records" };
const ST: Record<string, ["neutral" | "good" | "warn" | "bad" | "navy", string]> = {
  uploaded: ["neutral", "Saved, not read"],
  processing: ["navy", "Reading"],
  review: ["warn", "Needs review"],
  done: ["good", "Finished"],
  failed: ["bad", "Could not read"],
};
export default async function Page({ searchParams }: { searchParams: Query }) {
  const c = await requireBusiness(),
    k = first((await searchParams).kind),
    ai = providers().length > 0,
    q = await quota(c, "scans");
  const docs = must(
    await c.db
      .from("uploaded_documents")
      .select("id,kind,file_name,raw_text,status,created_at,error")
      .eq("business_id", c.business.id)
      .order("created_at", { ascending: false })
      .limit(50),
  ) as {
    id: string;
    kind: string;
    file_name: string | null;
    raw_text: string | null;
    status: string;
    created_at: string;
  }[];
  const ex = docs.length
    ? (must(
        await c.db
          .from("document_extractions")
          .select("document_id,status")
          .in(
            "document_id",
            docs.map((d) => d.id),
          )
          .limit(1000),
      ) as { document_id: string; status: string }[])
    : [];
  return (
    <>
      <PageHead title="Scan business records" sub="You check every record before it is saved." />
      <Capture
        start={k === "receipt" || k === "note" ? k : "notebook"}
        aiReady={ai}
        left={q.limit === null ? null : q.left}
      />
      <Section title="Uploads">
        {docs.length ? (
          <ul className="book">
            {docs.map((d) => {
              const e = ex.filter((x) => x.document_id === d.id),
                n = (s: string) => e.filter((x) => x.status === s).length;
              return (
                <ListRow
                  key={d.id}
                  href={`/scan/${d.id}`}
                  title={d.kind === "note" ? (d.raw_text ?? "Note").split("\n")[0] : (d.file_name ?? "Photo")}
                  note={`${new Date(d.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: c.business.timezone })}. ${e.length ? `${plural(e.length, "record")} found, ${n("confirmed")} saved, ${n("pending")} to review` : d.kind === "receipt" && d.status === "done" ? "Attached to an expense" : "No records yet"}`}
                  right={<Badge tone={ST[d.status][0]}>{ST[d.status][1]}</Badge>}
                />
              );
            })}
          </ul>
        ) : (
          <Empty title="No uploads yet">
            Pages you scan stay here, so you can always compare a record with the original.
          </Empty>
        )}
      </Section>
    </>
  );
}
