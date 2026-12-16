"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { invoiceFromSale, updateTransactionDetails, voidTransaction } from "@/app/actions/records";
import { toast } from "./toast";
import { Notice } from "./ui/basics";
import { Button } from "./ui/button";
import { ConfirmButton, Dialog } from "./ui/dialog";
import { TextArea, TextField } from "./ui/field";
export function VoidButton({ id, label }: { id: string; label: string }) {
  return (
    <ConfirmButton
      danger
      needsReason
      label="Void"
      title={`Void ${label}?`}
      description="It will be taken out of your totals, and any stock or debt it changed will be put back. The record stays in your history."
      confirmLabel="Void record"
      action={(r) => voidTransaction(id, r)}
      onDone={() => toast("Record voided")}
    />
  );
}
export function InvoiceButton({ saleId, children }: { saleId: string; children: React.ReactNode }) {
  const router = useRouter(),
    [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      busy={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await invoiceFromSale(saleId);
          if (r.ok) router.push(`/invoices/${r.data}`);
          else toast(r.error);
        } finally {
          setBusy(false);
        }
      }}
    >
      {children}
    </Button>
  );
}
export function EditDetails({
  id,
  notes,
  due,
  hasDue,
  saleDate,
}: {
  id: string;
  notes: string;
  due: string;
  hasDue: boolean;
  saleDate: string;
}) {
  const [open, setOpen] = useState(false),
    [n, setN] = useState(notes),
    [d, setD] = useState(due),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState<string | null>(null);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {hasDue ? "Edit due date or note" : "Edit note"}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={hasDue ? "Due date and note" : "Note"}
        description="To change amounts or items, use Correct instead."
      >
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const r = await updateTransactionDetails(id, n, hasDue ? d : null);
            setBusy(false);
            if (r.ok) {
              setOpen(false);
              toast("Changes saved");
            } else setErr(r.error);
          }}
        >
          {hasDue && (
            <TextField type="date" label="Due date" value={d} min={saleDate} onChange={(e) => setD(e.target.value)} />
          )}
          <TextArea label="Note" optional value={n} onChange={(e) => setN(e.target.value)} maxLength={1000} />
          {err && <Notice tone="bad">{err}</Notice>}
          <Button type="submit" busy={busy} className="w-full">
            Save changes
          </Button>
        </form>
      </Dialog>
    </>
  );
}
