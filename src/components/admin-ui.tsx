"use client";
import { useState } from "react";
import { adminAction } from "@/app/actions/account";
import { toast } from "./toast";
import { Card, Notice } from "./ui/basics";
import { Button } from "./ui/button";
import { ConfirmButton } from "./ui/dialog";
import { AmountField, SelectField, TextArea, TextField } from "./ui/field";
const run = async (a: string, p: Record<string, unknown>, ok: string) => {
  const r = await adminAction(a, p);
  toast(r.ok ? ok : r.error);
  return r;
};
export function SuspendUser({ id, name, suspended }: { id: string; name: string; suspended: boolean }) {
  return suspended ? (
    <Button size="sm" variant="outline" onClick={() => void run("restore_user", { id }, "Access restored")}>
      Restore access
    </Button>
  ) : (
    <ConfirmButton
      variant="quiet"
      danger
      label="Suspend"
      title={`Suspend ${name}?`}
      description="They will be signed out of their records at once. Nothing is deleted, and you can restore access later."
      confirmLabel="Suspend account"
      action={() => adminAction("suspend_user", { id })}
      onDone={() => toast("Account suspended")}
    />
  );
}
export function TicketReply({ id, reply, status }: { id: string; reply: string | null; status: string }) {
  const [t, setT] = useState(reply ?? ""),
    [busy, setBusy] = useState(false);
  return (
    <form
      className="mt-3 space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await run("reply_ticket", { id, reply: t }, "Reply sent");
        setBusy(false);
      }}
    >
      <TextArea label="Reply" value={t} onChange={(e) => setT(e.target.value)} maxLength={4000} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" busy={busy} disabled={!t.trim()}>
          Send reply
        </Button>
        {status !== "closed" && (
          <Button size="sm" variant="outline" onClick={() => void run("close_ticket", { id }, "Ticket closed")}>
            Close
          </Button>
        )}
      </div>
    </form>
  );
}
type Plan = {
  code: string;
  name: string;
  description: string;
  price_kobo: number;
  paystack_plan_code: string | null;
  limits: Record<string, number | null>;
  active: boolean;
};
export function PlanForm({ p }: { p: Plan }) {
  const [v, setV] = useState({
      name: p.name,
      description: p.description,
      price: (p.price_kobo / 100) as number | null,
      code: p.paystack_plan_code ?? "",
      scans: p.limits.scans ?? (null as number | null),
      questions: p.limits.questions ?? (null as number | null),
      active: p.active,
    }),
    [busy, setBusy] = useState(false);
  const set = (x: Partial<typeof v>) => setV((a) => ({ ...a, ...x }));
  return (
    <Card>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await run(
            "save_plan",
            {
              code: p.code,
              name: v.name,
              description: v.description,
              price_kobo: Math.round((v.price ?? 0) * 100),
              paystack_plan_code: v.code,
              limits: { scans: v.scans, questions: v.questions },
              active: v.active,
            },
            "Plan saved",
          );
          setBusy(false);
        }}
      >
        <h2 className="text-lg font-bold">{p.name}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Name" value={v.name} onChange={(e) => set({ name: e.target.value })} required />
          <AmountField label="Price a month" value={v.price} onValue={(price) => set({ price })} />
          <AmountField
            label="Scans a month"
            prefix={null}
            value={v.scans}
            onValue={(scans) => set({ scans })}
            hint="Leave empty for no limit."
          />
          <AmountField
            label="AI questions a month"
            prefix={null}
            value={v.questions}
            onValue={(questions) => set({ questions })}
            hint="Leave empty for no limit."
          />
        </div>
        <TextField label="Description" value={v.description} onChange={(e) => set({ description: e.target.value })} />
        {p.price_kobo > 0 && (
          <TextField
            label="Paystack plan code"
            optional
            value={v.code}
            onChange={(e) => set({ code: e.target.value })}
            placeholder="PLN_..."
            hint="Needed for automatic monthly renewal."
          />
        )}
        {p.code !== "free" && (
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              className="accent-navy size-5"
              checked={v.active}
              onChange={(e) => set({ active: e.target.checked })}
            />
            Show this plan to customers
          </label>
        )}
        <Button type="submit" size="sm" busy={busy}>
          Save plan
        </Button>
      </form>
    </Card>
  );
}
export function PlatformSettings({
  provider,
  signups,
  gemini,
  openai,
}: {
  provider: string;
  signups: boolean;
  gemini: boolean;
  openai: boolean;
}) {
  const [a, setA] = useState(provider),
    [s, setS] = useState(signups);
  return (
    <Card className="max-w-xl space-y-5">
      <SelectField
        label="Preferred AI service"
        value={a}
        onChange={(e) => {
          setA(e.target.value);
          void run("save_setting", { key: "ai_provider", value: e.target.value }, "Setting saved");
        }}
        hint="If the preferred one fails, the other is tried."
      >
        <option value="auto">Automatic</option>
        <option value="gemini">Gemini</option>
        <option value="openai">OpenAI</option>
      </SelectField>
      <Notice tone={gemini || openai ? "good" : "warn"}>
        Gemini key: {gemini ? "set" : "not set"}. OpenAI key: {openai ? "set" : "not set"}. Keys are set on the server,
        never here.
      </Notice>
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          className="accent-navy size-5"
          checked={s}
          onChange={(e) => {
            setS(e.target.checked);
            void run("save_setting", { key: "signups_open", value: e.target.checked }, "Setting saved");
          }}
        />
        New people can create accounts
      </label>
    </Card>
  );
}
