"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { recordTransaction } from "@/app/actions/records";
import { toast } from "../toast";
import { Notice } from "../ui/basics";
import { Button } from "../ui/button";
/** Saves one record. The key stays the same until it succeeds, so retrying after a dropped connection can never save twice. */
export function useRecord(kind: string, done: { message: string; to?: string | ((id: string) => string) }) {
  const router = useRouter(),
    key = useRef<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<{ error: string; code?: string } | null>(null);
  const save = async (payload: Record<string, unknown>) => {
    key.current ??= crypto.randomUUID();
    setBusy(true);
    setError(null);
    try {
      const r = await recordTransaction(kind, { ...payload, idempotency_key: key.current });
      if (!r.ok) {
        setError(r);
        setBusy(false);
        return;
      }
      key.current = null;
      toast(done.message);
      router.push(typeof done.to === "function" ? done.to(r.data.id) : (done.to ?? `/activity/${r.data.id}`));
    } catch {
      setError({
        error: "We could not reach BizMind. Nothing was lost: check your connection and tap Save again.",
        code: "NETWORK",
      });
      setBusy(false);
    }
  };
  return { save, busy, error, setError };
}
export function SaveError({
  error,
  onForce,
  busy,
}: {
  error: { error: string; code?: string } | null;
  onForce?: () => void;
  busy?: boolean;
}) {
  if (!error) return null;
  return (
    <Notice tone="bad">
      <p>{error.error}</p>
      {error.code === "INSUFFICIENT_STOCK" && onForce && (
        <div className="mt-2">
          <p className="text-ink mb-2">
            If you really sold these, save the sale now and correct the stock count after.
          </p>
          <Button size="sm" variant="outline" busy={busy} onClick={onForce}>
            Save anyway
          </Button>
        </div>
      )}
    </Notice>
  );
}
