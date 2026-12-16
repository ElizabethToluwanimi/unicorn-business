"use client";
import { useRef, useState } from "react";
import { Paperclip } from "lucide-react";
import { uploadDocument } from "@/lib/upload";
import { Button } from "../ui/button";
export function AttachReceipt({ value, onValue }: { value: string | null; onValue: (id: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState<string | null>(null);
  return (
    <div>
      <input
        ref={ref}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="sr-only"
        tabIndex={-1}
        aria-label="Receipt file"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setBusy(true);
          setMsg(null);
          const r = await uploadDocument(f, "receipt", false);
          setBusy(false);
          if (r.ok) {
            onValue(r.data.id);
            setMsg(f.name);
          } else setMsg(r.error);
        }}
      />
      <Button variant="outline" size="sm" busy={busy} onClick={() => ref.current?.click()}>
        <Paperclip className="size-4" aria-hidden />
        {value ? "Change receipt" : "Attach a receipt"}
      </Button>
      {msg && (
        <p className="text-muted mt-2 text-sm" role="status">
          {value ? `Attached: ${msg}` : msg}
        </p>
      )}
    </div>
  );
}
