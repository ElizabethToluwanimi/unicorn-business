"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Download, Share2 } from "lucide-react";
import {
  convertQuotation,
  duplicateQuotation,
  issueInvoice,
  setQuotationStatus,
  voidInvoice,
} from "@/app/actions/records";
import { money, PAYMENT_METHODS, symbol } from "@/lib/format";
import { toast } from "../toast";
import { Notice } from "../ui/basics";
import { Button } from "../ui/button";
import { ConfirmButton, Dialog } from "../ui/dialog";
import { AmountField, SelectField } from "../ui/field";
export function ShareDoc({
  kind,
  id,
  number,
  message,
  draft,
}: {
  kind: "quotation" | "invoice";
  id: string;
  number: string;
  message: string;
  draft?: boolean;
}) {
  const router = useRouter(),
    [busy, setBusy] = useState("");
  const get = async () => {
    const r = await fetch(`/api/documents/${kind}/${id}?download`);
    if (!r.ok) throw new Error((await r.json()).error);
    return new File([await r.blob()], `${number}.pdf`, { type: "application/pdf" });
  };
  const download = (f: File) => {
    const u = URL.createObjectURL(f),
      a = document.createElement("a");
    a.href = u;
    a.download = f.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 10000);
  };
  const run = async (share: boolean) => {
    setBusy(share ? "share" : "pdf");
    try {
      const f = await get();
      if (share && navigator.canShare?.({ files: [f] })) {
        await navigator.share({ files: [f], text: message });
        if (draft && kind === "quotation") {
          await setQuotationStatus(id, "sent");
          router.refresh();
        }
      } else {
        download(f);
        toast(share ? "PDF downloaded. Attach it in WhatsApp or email" : "PDF downloaded");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast((e as Error).message || "The PDF did not download. Try again.");
    }
    setBusy("");
  };
  return (
    <>
      <Button size="sm" variant="outline" busy={busy === "pdf"} onClick={() => void run(false)}>
        <Download className="size-4" aria-hidden />
        Download PDF
      </Button>
      <Button size="sm" variant="outline" busy={busy === "share"} onClick={() => void run(true)}>
        <Share2 className="size-4" aria-hidden />
        Share
      </Button>
    </>
  );
}
export function QuoteActions({ id, status }: { id: string; status: string }) {
  const router = useRouter(),
    [busy, setBusy] = useState("");
  const mark = (s: string, l: string, v: "primary" | "outline" = "outline") => (
    <Button
      key={s}
      size="sm"
      variant={v}
      busy={busy === s}
      disabled={!!busy}
      onClick={async () => {
        setBusy(s);
        const r = await setQuotationStatus(id, s);
        setBusy("");
        toast(r.ok ? `Marked as ${s}` : r.error);
        router.refresh();
      }}
    >
      {l}
    </Button>
  );
  const open = async (
    f: () => Promise<{ ok: true; data: string } | { ok: false; error: string }>,
    n: string,
    to: string,
  ) => {
    setBusy(n);
    const r = await f();
    if (r.ok) router.push(`${to}/${r.data}${n === "dup" ? "/edit" : ""}`);
    else {
      toast(r.error);
      setBusy("");
    }
  };
  return (
    <>
      {(status === "accepted" || status === "converted") && (
        <Button
          size="sm"
          busy={busy === "conv"}
          disabled={!!busy}
          onClick={() => void open(() => convertQuotation(id), "conv", "/invoices")}
        >
          {status === "converted" ? "Open invoice" : "Create invoice"}
        </Button>
      )}
      {["draft", "sent", "expired"].includes(status) && mark("accepted", "Customer accepted", "primary")}
      {status === "draft" && mark("sent", "Mark as sent")}
      {["draft", "sent"].includes(status) && (
        <>
          {mark("rejected", "Customer said no")}
          {mark("expired", "Mark as expired")}
        </>
      )}
      {status === "rejected" && mark("accepted", "Customer accepted")}
      <Button
        size="sm"
        variant="outline"
        busy={busy === "dup"}
        disabled={!!busy}
        onClick={() => void open(() => duplicateQuotation(id), "dup", "/quotations")}
      >
        Duplicate
      </Button>
    </>
  );
}
export function IssueButton({ id, total, currency }: { id: string; total: number; currency: string }) {
  const router = useRouter(),
    [open, setOpen] = useState(false),
    [paid, setPaid] = useState<number | null>(null),
    [method, setMethod] = useState("Bank transfer"),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState<{ error: string; code?: string } | null>(null);
  const go = async (force = false) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await issueInvoice(id, { amount_paid: paid ?? 0, payment_method: method, allow_negative: force });
      if (r.ok) {
        setOpen(false);
        toast("Invoice issued and sale recorded");
        router.refresh();
      } else setErr(r);
    } catch {
      setErr({ error: "We could not reach BizMind. Try again. The sale will not be recorded twice." });
    }
    setBusy(false);
  };
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        Issue invoice
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Issue this invoice?"
        description={`This records a sale of ${money(total, currency)}, updates your stock and adds any balance to what the customer owes you.`}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void go();
          }}
        >
          <AmountField
            label="Has the customer paid anything yet?"
            optional
            prefix={symbol(currency)}
            value={paid}
            onValue={setPaid}
            error={(paid ?? 0) > total ? "More than the total." : null}
          />
          {!!paid && (
            <SelectField label="Paid by" value={method} onChange={(e) => setMethod(e.target.value)}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </SelectField>
          )}
          {err && (
            <Notice tone="bad">
              <p>{err.error}</p>
              {err.code === "INSUFFICIENT_STOCK" && (
                <Button size="sm" variant="outline" className="mt-2" busy={busy} onClick={() => void go(true)}>
                  Issue anyway
                </Button>
              )}
            </Notice>
          )}
          <Button type="submit" busy={busy} className="w-full">
            Issue invoice and record sale
          </Button>
        </form>
      </Dialog>
    </>
  );
}
export function VoidInvoice({
  id,
  number,
  createdSale,
  issued,
}: {
  id: string;
  number: string;
  createdSale: boolean;
  issued: boolean;
}) {
  const router = useRouter();
  return (
    <ConfirmButton
      danger
      needsReason
      variant="quiet"
      label="Void"
      title={`Void ${number}?`}
      description={
        !issued
          ? "This draft will be cancelled. No sale was recorded."
          : createdSale
            ? "The sale this invoice recorded will also be voided, and stock and debt put back."
            : "Only the invoice is cancelled. The sale it was made from stays in your records."
      }
      confirmLabel="Void invoice"
      action={(r) => voidInvoice(id, r)}
      onDone={() => {
        toast("Invoice voided");
        router.refresh();
      }}
    />
  );
}
