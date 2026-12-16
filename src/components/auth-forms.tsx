"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import {
  createBusiness,
  login,
  register,
  requestReset,
  resendConfirmation,
  setPassword,
  type FormState,
} from "@/app/actions/account";
import { BUSINESS_CATEGORIES, CURRENCIES } from "@/lib/format";
import { Notice } from "./ui/basics";
import { SelectField, TextArea, TextField } from "./ui/field";
import { Submit } from "./ui/submit";
import { Button } from "./ui/button";

const Msg = ({ s }: { s: FormState }) =>
  s?.error ? <Notice tone="bad">{s.error}</Notice> : s?.message ? <Notice tone="good">{s.message}</Notice> : null;
function Password({
  name = "password",
  label = "Password",
  hint,
  auto,
}: {
  name?: string;
  label?: string;
  hint?: string;
  auto: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <TextField
        label={label}
        name={name}
        type={show ? "text" : "password"}
        autoComplete={auto}
        hint={hint}
        required
        minLength={auto === "new-password" ? 8 : undefined}
      />
      <Button variant="quiet" size="sm" className="absolute -top-2.5 right-0" onClick={() => setShow((s) => !s)}>
        {show ? "Hide" : "Show"}
      </Button>
    </div>
  );
}
export function LoginForm({ next, notice }: { next?: string; notice?: string }) {
  const [s, a] = useActionState(login, null);
  return (
    <form action={a} className="space-y-4">
      {notice && <Notice tone="warn">{notice}</Notice>}
      <Msg s={s} />
      <input type="hidden" name="next" value={next ?? ""} />
      <TextField
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        defaultValue={s?.values?.email}
        required
      />
      <Password auto="current-password" />
      <Submit className="w-full">Sign in</Submit>
      <div className="text-link flex flex-wrap justify-between gap-2 text-sm font-semibold">
        <Link className="py-2" href="/forgot-password">
          Forgot your password?
        </Link>
        <Link className="py-2" href="/register">
          Create an account
        </Link>
      </div>
    </form>
  );
}
export function RegisterForm() {
  const [s, a] = useActionState(register, null);
  const v = s?.values;
  return (
    <form action={a} className="space-y-4">
      <Msg s={s} />
      <TextField label="Full name" name="full_name" autoComplete="name" defaultValue={v?.full_name} required />
      <TextField label="Email" name="email" type="email" autoComplete="email" defaultValue={v?.email} required />
      <TextField label="Phone number" name="phone" type="tel" autoComplete="tel" defaultValue={v?.phone} required />
      <Password auto="new-password" hint="At least 8 characters." />
      <Submit className="w-full">Create account</Submit>
      <p className="text-muted text-sm">
        Already have an account?{" "}
        <Link className="text-link font-semibold" href="/login">
          Sign in
        </Link>
      </p>
    </form>
  );
}
export function ForgotForm() {
  const [s, a] = useActionState(requestReset, null);
  return (
    <form action={a} className="space-y-4">
      <Msg s={s} />
      <TextField
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        defaultValue={s?.values?.email}
        required
      />
      <Submit className="w-full">Send reset link</Submit>
      <Link className="text-link inline-block py-2 text-sm font-semibold" href="/login">
        Back to sign in
      </Link>
    </form>
  );
}
export function ResetForm() {
  const [s, a] = useActionState(setPassword, null);
  return (
    <form action={a} className="space-y-4">
      <Msg s={s} />
      <Password auto="new-password" label="New password" hint="At least 8 characters." />
      <Password auto="new-password" name="confirm" label="New password again" />
      <Submit className="w-full">Save new password</Submit>
    </form>
  );
}
export function ResendForm({ email }: { email: string }) {
  const [s, a] = useActionState(resendConfirmation, null);
  return (
    <form action={a} className="space-y-4">
      <Msg s={s} />
      <input type="hidden" name="email" value={email} />
      <Submit variant="outline" className="w-full">
        Send the link again
      </Submit>
    </form>
  );
}
export function BusinessForm() {
  const [s, a] = useActionState(createBusiness, null);
  const v = s?.values;
  return (
    <form action={a} className="space-y-4" key={JSON.stringify(v)}>
      <Msg s={s} />
      <TextField
        label="Business name"
        name="name"
        autoComplete="organization"
        defaultValue={v?.name}
        required
        maxLength={120}
      />
      <SelectField label="What kind of business?" name="category" defaultValue={v?.category ?? ""} required>
        <option value="" disabled>
          Choose one
        </option>
        {BUSINESS_CATEGORIES.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </SelectField>
      <TextField
        label="Where is it?"
        name="location"
        placeholder="For example: Bodija, Ibadan"
        defaultValue={v?.location}
        maxLength={160}
      />
      <SelectField label="Currency" name="currency" defaultValue={v?.currency ?? "NGN"}>
        {CURRENCIES.map((c) => (
          <option key={c.code} value={c.code}>
            {c.label}
          </option>
        ))}
      </SelectField>
      <TextArea
        label="What do you sell or do?"
        optional
        name="description"
        defaultValue={v?.description}
        rows={2}
        maxLength={500}
      />
      <Submit className="w-full">Continue</Submit>
    </form>
  );
}
