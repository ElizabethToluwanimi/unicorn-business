"use client";
import { useActionState } from "react";
import { openTicket, saveBusiness, uploadLogo } from "@/app/actions/account";
import { BUSINESS_CATEGORIES } from "@/lib/format";
import type { Business } from "@/lib/types";
import { Card, Notice } from "./ui/basics";
import { SelectField, TextArea, TextField } from "./ui/field";
import { Submit } from "./ui/submit";
const D = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const Msg = ({ s }: { s: { error?: string; message?: string } | null }) =>
  s?.error ? <Notice tone="bad">{s.error}</Notice> : s?.message ? <Notice tone="good">{s.message}</Notice> : null;
export function LogoForm({ has }: { has: boolean }) {
  const [s, a] = useActionState(uploadLogo, null);
  return (
    <Card>
      <form action={a} className="space-y-3">
        <h2 className="font-bold">Logo</h2>
        {has && (
          <img
            src={`/api/files/logo?${s?.message ? "new" : ""}`}
            alt="Your logo"
            className="max-h-20 max-w-52 object-contain"
          />
        )}
        <label className="block">
          <span className="sr-only">Logo image</span>
          <input
            type="file"
            name="logo"
            accept="image/png,image/jpeg"
            className="file:text-navy block w-full text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-solid file:border-[#b9c3d1] file:bg-white file:px-4 file:font-semibold"
          />
        </label>
        <p className="text-muted text-sm">PNG or JPG, under 1 MB. It appears on quotations and invoices.</p>
        <Msg s={s} />
        <Submit size="sm" variant="outline">
          Save logo
        </Submit>
      </form>
    </Card>
  );
}
export function BusinessSettings({ b }: { b: Business }) {
  const [s, a] = useActionState(saveBusiness, null);
  return (
    <Card>
      <form action={a} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Business name" name="name" defaultValue={b.name} required maxLength={120} />
          <SelectField label="Kind of business" name="category" defaultValue={b.category}>
            {[...new Set([b.category, ...BUSINESS_CATEGORIES])].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </SelectField>
          <TextField label="Location" name="location" defaultValue={b.location ?? ""} maxLength={160} />
          <TextField label="Phone" name="phone" type="tel" defaultValue={b.phone ?? ""} maxLength={30} />
          <TextField label="Email" name="email" type="email" defaultValue={b.email ?? ""} />
          <TextField
            label="Registration number"
            optional
            name="registration_info"
            defaultValue={b.registration_info ?? ""}
            maxLength={160}
            placeholder="For example: BN 1234567"
          />
        </div>
        <TextField label="Address on documents" name="address" defaultValue={b.address ?? ""} maxLength={300} />
        <TextArea
          label="What you sell or do"
          optional
          name="description"
          defaultValue={b.description ?? ""}
          rows={2}
          maxLength={500}
        />
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold">Days you are open</legend>
          <div className="flex flex-wrap gap-2">
            {D.map((d, i) => (
              <label
                key={d}
                className="border-line has-checked:border-navy has-checked:bg-navy-soft flex min-h-11 items-center gap-2 rounded-lg border px-3"
              >
                <input
                  type="checkbox"
                  name="open_days"
                  value={i + 1}
                  defaultChecked={b.open_days.includes(i + 1)}
                  className="accent-navy size-4"
                />
                {d}
              </label>
            ))}
          </div>
        </fieldset>
        <h2 className="border-line border-t pt-4 font-bold">Quotations and invoices</h2>
        <TextField
          label="Quotations are valid for, in days"
          name="quote_validity_days"
          type="number"
          min={1}
          max={365}
          defaultValue={b.quote_validity_days}
          className="max-w-60"
        />
        <TextArea
          label="Usual terms and conditions"
          optional
          name="default_terms"
          defaultValue={b.default_terms ?? ""}
          rows={4}
          maxLength={3000}
          hint="Added to every new quotation and invoice. You can change them each time."
        />
        <Msg s={s} />
        <Submit>Save changes</Submit>
      </form>
    </Card>
  );
}
export function TicketForm() {
  const [s, a] = useActionState(openTicket, null);
  return (
    <Card>
      <form action={a} className="space-y-4" key={s?.message ?? "f"}>
        <TextField label="Subject" name="subject" defaultValue={s?.values?.subject} required maxLength={160} />
        <TextArea
          label="What do you need help with?"
          name="message"
          defaultValue={s?.values?.message}
          required
          rows={5}
          maxLength={4000}
        />
        <Msg s={s} />
        <Submit>Send message</Submit>
      </form>
    </Card>
  );
}
