import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReadAgain, Review, TypeItIn, type Ex } from "@/components/scan/review";
import { Card, Notice, PageHead } from "@/components/ui/basics";
import { providers } from "@/lib/ai/provider";
import { pickLists } from "@/lib/data";
import { plural } from "@/lib/format";
import { needsReview, review } from "@/lib/scan/extraction";
import { must, requireBusiness } from "@/lib/session";
export const metadata: Metadata = { title: "Review records" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    c = await requireBusiness();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: d } = await c.db
    .from("uploaded_documents")
    .select("*")
    .eq("id", id)
    .eq("business_id", c.business.id)
    .maybeSingle();
  if (!d) notFound();
  const list = must(
      await c.db
        .from("document_extractions")
        .select("id,kind,data,confidence,status,transaction_id")
        .eq("document_id", id)
        .eq("business_id", c.business.id)
        .order("position"),
    ) as Ex[],
    l = await pickLists(c),
    ai = providers().length > 0;
  const pending = list.filter((x) => x.status === "pending"),
    unsure = pending.filter((x) => {
      const r = review({ ...x.data, kind: x.kind as Ex["data"]["kind"] }, c.today);
      return needsReview(x.data, r.issues);
    }).length,
    note = d.kind === "note";
  const msg = pending.length
    ? unsure && unsure < pending.length
      ? `${plural(pending.length - unsure, "record")} extracted successfully. ${unsure} ${unsure === 1 ? "needs" : "need"} review.`
      : `${plural(pending.length, "record")} extracted. Review before importing.`
    : null;
  return (
    <>
      <PageHead title={note ? "Review your note" : "Review this page"} back={{ href: "/scan", label: "Scan records" }}>
        {!note && d.status !== "done" && (
          <ReadAgain id={id} aiReady={ai} label={list.length ? "Read again" : "Read this page"} />
        )}
      </PageHead>
      {msg && (
        <Notice tone={unsure ? "warn" : "good"} className="mb-4">
          {msg}
        </Notice>
      )}
      {!pending.length && list.length > 0 && (
        <Notice tone="good" className="mb-4">
          All done. {plural(list.filter((x) => x.status === "confirmed").length, "record")} saved from this{" "}
          {note ? "note" : "page"}.
        </Notice>
      )}
      {d.error && (
        <Notice tone={d.status === "failed" ? "bad" : "warn"} className="mb-4">
          {d.error}
        </Notice>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="min-w-0 space-y-4 lg:sticky lg:top-6">
          {note ? (
            <Card>
              <h2 className="mb-2 font-bold">Your note</h2>
              <p className="text-lg whitespace-pre-wrap">{d.raw_text}</p>
            </Card>
          ) : (
            <figure className="border-line overflow-hidden rounded-xl border bg-white">
              {d.mime_type === "application/pdf" ? (
                <object
                  data={`/api/files/${id}`}
                  type="application/pdf"
                  className="h-[70dvh] w-full"
                  aria-label="The original document"
                >
                  <a className="text-link block p-5 font-semibold" href={`/api/files/${id}`}>
                    Open the PDF
                  </a>
                </object>
              ) : (
                <a
                  href={`/api/files/${id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="block max-h-[70dvh] overflow-auto"
                >
                  <img src={`/api/files/${id}`} alt="The original page you uploaded" className="w-full" />
                </a>
              )}
              <figcaption className="border-line text-muted border-t px-4 py-2.5 text-sm">
                The original. Tap it to see it larger.
              </figcaption>
            </figure>
          )}
          {!note && d.raw_text && (
            <details className="border-line rounded-xl border bg-white px-4 py-3">
              <summary className="cursor-pointer font-semibold">What BizMind read</summary>
              <p className="text-muted mt-2 text-sm whitespace-pre-wrap">{d.raw_text}</p>
            </details>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <Review
            list={list}
            receipt={d.kind === "receipt"}
            adjustDefault={note}
            b={c.business}
            today={c.today}
            products={l.products}
            customers={l.customers}
            suppliers={l.suppliers}
          />
          {!note && <TypeItIn id={id} />}
        </div>
      </div>
    </>
  );
}
