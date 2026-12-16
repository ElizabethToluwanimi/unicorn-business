"use client";
import { useId, useState } from "react";
import { cn } from "@/lib/cn";
import { parseAmount } from "@/lib/format";

type Base = {
  label: string;
  hint?: React.ReactNode;
  error?: string | null;
  className?: string;
  hideLabel?: boolean;
  optional?: boolean;
};
export function Field({
  label,
  hint,
  error,
  className,
  hideLabel,
  optional,
  children,
}: Base & { children: (a: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => React.ReactNode }) {
  const id = useId(),
    d = error || hint ? `${id}-d` : undefined;
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className={cn("mb-1.5 block text-sm font-semibold", hideLabel && "sr-only")}>
        {label}
        {optional && <span className="text-muted font-normal"> (optional)</span>}
      </label>
      {children({ id, "aria-describedby": d, "aria-invalid": error ? true : undefined })}
      {(error || hint) && (
        <p id={d} className={cn("mt-1.5 text-sm", error ? "text-bad" : "text-muted")}>
          {error || hint}
        </p>
      )}
    </div>
  );
}
export function TextField({
  label,
  hint,
  error,
  className,
  hideLabel,
  optional,
  ...p
}: Base & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Field {...{ label, hint, error, className, hideLabel, optional }}>
      {(a) => <input className="control" {...a} {...p} />}
    </Field>
  );
}
export function TextArea({
  label,
  hint,
  error,
  className,
  hideLabel,
  optional,
  ...p
}: Base & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <Field {...{ label, hint, error, className, hideLabel, optional }}>
      {(a) => <textarea className="control" rows={3} {...a} {...p} />}
    </Field>
  );
}
export function SelectField({
  label,
  hint,
  error,
  className,
  hideLabel,
  optional,
  children,
  ...p
}: Base & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <Field {...{ label, hint, error, className, hideLabel, optional }}>
      {(a) => (
        <select className="control" {...a} {...p}>
          {children}
        </select>
      )}
    </Field>
  );
}

/** Accepts 60000, 60,000 or 60k. The parent always receives a number, or null when the box is empty or unclear. */
export function AmountField({
  value,
  onValue,
  label,
  hint,
  error,
  className,
  hideLabel,
  optional,
  prefix = "₦",
  ...p
}: Base & { value: number | null; onValue: (v: number | null) => void; prefix?: string | null } & Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "value" | "prefix"
  >) {
  const show = (v: number | null) => (v === null ? "" : v.toLocaleString("en-NG", { maximumFractionDigits: 3 }));
  const [draft, setDraft] = useState<string | null>(null);
  const unclear = draft !== null && draft.trim() !== "" && parseAmount(draft) === null;
  return (
    <Field
      {...{ label, hint, className, hideLabel, optional }}
      error={error ?? (unclear ? "Enter a number, like 60000 or 60k." : null)}
    >
      {(a) => (
        <div className="relative">
          {prefix && (
            <span className="text-muted pointer-events-none absolute inset-y-0 left-3 flex items-center" aria-hidden>
              {prefix}
            </span>
          )}
          <input
            className={cn("control text-right", prefix && "pl-9")}
            inputMode="text"
            autoComplete="off"
            {...a}
            {...p}
            value={draft ?? show(value)}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              setDraft(e.target.value);
              const v = parseAmount(e.target.value);
              onValue(e.target.value.trim() ? v : null);
            }}
            onBlur={() => {
              if (!unclear) setDraft(null);
            }}
          />
        </div>
      )}
    </Field>
  );
}
