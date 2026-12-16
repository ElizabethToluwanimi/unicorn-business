"use client";
import { useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { Field } from "./field";
export type Option = { id: string; label: string; note?: string };
/** Type anything, or pick a saved name. Picking sets the id; typing a saved name exactly also links it. */
export function Combo({
  label,
  value,
  id: selected,
  options,
  onChange,
  placeholder,
  hint,
  error,
  hideLabel,
  optional,
  className,
  createHint,
}: {
  label: string;
  value: string;
  id: string | null;
  options: Option[];
  onChange: (text: string, id: string | null) => void;
  placeholder?: string;
  hint?: React.ReactNode;
  error?: string | null;
  hideLabel?: boolean;
  optional?: boolean;
  className?: string;
  createHint?: string;
}) {
  const list = useId(),
    [open, setOpen] = useState(false),
    [at, setAt] = useState(-1),
    box = useRef<HTMLDivElement>(null);
  const found = useMemo(() => {
    const q = value.trim().toLowerCase();
    return (selected || !q ? options : options.filter((o) => o.label.toLowerCase().includes(q))).slice(0, 30);
  }, [options, value, selected]);
  const pick = (o: Option) => {
    onChange(o.label, o.id);
    setOpen(false);
    setAt(-1);
  };
  return (
    <Field
      {...{ label, error, hideLabel, optional, className }}
      hint={hint ?? (value.trim() && !selected && createHint ? createHint : undefined)}
    >
      {(a) => (
        <div
          ref={box}
          className="relative"
          onBlur={(e) => {
            if (!box.current?.contains(e.relatedTarget)) setOpen(false);
          }}
        >
          <input
            {...a}
            className="control"
            role="combobox"
            aria-expanded={open && found.length > 0}
            aria-controls={list}
            aria-autocomplete="list"
            aria-activedescendant={open && at >= 0 ? `${list}-${at}` : undefined}
            autoComplete="off"
            placeholder={placeholder}
            value={value}
            maxLength={120}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onChange={(e) => {
              const t = e.target.value;
              onChange(t, options.find((o) => o.label.toLowerCase() === t.trim().toLowerCase())?.id ?? null);
              setOpen(true);
              setAt(-1);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setOpen(true);
                setAt((i) => Math.min(found.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setAt((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && open && at >= 0 && found[at]) {
                e.preventDefault();
                pick(found[at]);
              } else if (e.key === "Escape") setOpen(false);
            }}
          />
          {open && found.length > 0 && (
            <ul
              id={list}
              role="listbox"
              aria-label={label}
              className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border border-[#b9c3d1] bg-white py-1 shadow-lg"
            >
              {found.map((o, i) => (
                <li
                  key={o.id}
                  id={`${list}-${i}`}
                  role="option"
                  aria-selected={o.id === selected}
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(o)}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3 py-1.5",
                    (i === at || o.id === selected) && "bg-navy-soft",
                  )}
                >
                  <span className="min-w-0 truncate">{o.label}</span>
                  {o.note && <span className="text-muted shrink-0 text-sm">{o.note}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Field>
  );
}
