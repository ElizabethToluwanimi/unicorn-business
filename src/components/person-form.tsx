"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { archiveRecord, savePerson } from "@/app/actions/records";
import { toast } from "./toast";
import { Card, Notice } from "./ui/basics";
import { Button } from "./ui/button";
import { ConfirmButton } from "./ui/dialog";
import { TextArea, TextField } from "./ui/field";
type P = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes?: string | null;
  products_supplied?: string | null;
  archived_at: string | null;
};
export function PersonForm({
  kind,
  person,
  canManage,
}: {
  kind: "customers" | "suppliers";
  person?: P;
  canManage?: boolean;
}) {
  const router = useRouter(),
    one = kind === "customers" ? "customer" : "supplier";
  const [v, setV] = useState({
      name: person?.name ?? "",
      phone: person?.phone ?? "",
      email: person?.email ?? "",
      address: person?.address ?? "",
      notes: person?.notes ?? "",
      products_supplied: person?.products_supplied ?? "",
    }),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState<string | null>(null),
    [tried, setTried] = useState(false);
  const on = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setV((x) => ({ ...x, [k]: e.target.value }));
  return (
    <>
      <form
        noValidate
        className="max-w-xl"
        onSubmit={async (e) => {
          e.preventDefault();
          setTried(true);
          if (!v.name.trim()) return;
          setBusy(true);
          setErr(null);
          try {
            const r = await savePerson(kind, person?.id ?? null, v);
            if (r.ok) {
              toast(person ? "Changes saved" : `${v.name} added`);
              router.push(`/${kind}/${r.data.id}`);
            } else {
              setErr(r.error);
              setBusy(false);
            }
          } catch {
            setErr("We could not reach BizMind. Check your connection and try again.");
            setBusy(false);
          }
        }}
      >
        <Card className="space-y-4">
          <TextField
            label={kind === "customers" ? "Full name" : "Supplier name"}
            value={v.name}
            onChange={on("name")}
            error={tried && !v.name.trim() ? `Enter the ${one}'s name.` : null}
            maxLength={120}
          />
          <TextField
            label="Phone number"
            optional
            type="tel"
            value={v.phone}
            onChange={on("phone")}
            hint={kind === "customers" ? "Needed to send payment reminders on WhatsApp." : undefined}
            maxLength={30}
          />
          <TextField label="Email" optional type="email" value={v.email} onChange={on("email")} />
          <TextField label="Address" optional value={v.address} onChange={on("address")} maxLength={300} />
          {kind === "customers" ? (
            <TextArea label="Notes" optional value={v.notes} onChange={on("notes")} maxLength={1000} />
          ) : (
            <TextArea
              label="What they supply"
              optional
              value={v.products_supplied}
              onChange={on("products_supplied")}
              maxLength={500}
            />
          )}
          {err && <Notice tone="bad">{err}</Notice>}
          <Button type="submit" busy={busy} className="w-full">
            {person ? "Save changes" : `Add ${one}`}
          </Button>
        </Card>
      </form>
      {person && canManage && (
        <div className="mt-5">
          {person.archived_at ? (
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                const r = await archiveRecord(kind, person.id, false);
                toast(r.ok ? "Restored" : r.error);
              }}
            >
              Restore {one}
            </Button>
          ) : (
            <ConfirmButton
              variant="quiet"
              danger
              label={`Archive ${one}`}
              title={`Archive ${person.name}?`}
              description="They will no longer appear in your lists. Past records stay as they are, and you can restore them later."
              confirmLabel="Archive"
              action={() => archiveRecord(kind, person.id, true)}
              onDone={() => {
                toast("Archived");
                router.push(`/${kind}`);
              }}
            />
          )}
        </div>
      )}
    </>
  );
}
