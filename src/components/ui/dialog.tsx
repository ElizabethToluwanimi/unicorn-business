"use client";
import * as D from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useState } from "react";
import { Button } from "./button";
import { TextField } from "./field";
import { Notice } from "./basics";
import type { Result } from "@/lib/types";

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="bg-navy-deep/50 fixed inset-0 z-50" />
        <D.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-2xl bg-white p-5 pb-8 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:w-[30rem] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:pb-5"
        >
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <D.Title className="text-lg font-bold">{title}</D.Title>
              {description && <D.Description className="text-muted mt-1">{description}</D.Description>}
            </div>
            <D.Close asChild>
              <Button variant="quiet" size="icon" className="-mt-2 -mr-2" aria-label="Close">
                <X className="size-5" />
              </Button>
            </D.Close>
          </div>
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
/** A button that asks before doing something that matters, and asks why when the reason goes into the history. */
export function ConfirmButton({
  label,
  title,
  description,
  confirmLabel,
  needsReason,
  action,
  onDone,
  variant = "outline",
  size = "sm",
  danger,
}: {
  label: React.ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  needsReason?: boolean;
  action: (reason: string) => Promise<Result>;
  onDone?: () => void;
  variant?: "outline" | "quiet" | "primary";
  size?: "sm" | "md";
  danger?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [reason, setReason] = useState("");
  const go = async () => {
    if (needsReason && !reason.trim()) return setError("Write a short reason first.");
    setBusy(true);
    setError(null);
    try {
      const r = await action(reason.trim());
      if (r.ok) {
        setOpen(false);
        onDone?.();
      } else setError(r.error);
    } catch {
      setError("We could not reach BizMind. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button
        variant={variant}
        size={size}
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={title} description={description}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void go();
          }}
          className="space-y-4"
        >
          {needsReason && (
            <TextField
              label="Reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
              autoFocus
            />
          )}
          {error && <Notice tone="bad">{error}</Notice>}
          <div className="flex gap-3">
            <Button type="submit" variant={danger ? "danger" : "primary"} busy={busy} className="flex-1">
              {confirmLabel}
            </Button>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
