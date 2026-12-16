"use client";
import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
export const toast = (m: string) => window.dispatchEvent(new CustomEvent("bm-toast", { detail: m }));
export function Toaster() {
  const [m, setM] = useState<string | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const f = (e: Event) => {
      setM((e as CustomEvent<string>).detail);
      clearTimeout(t);
      t = setTimeout(() => setM(null), 4500);
    };
    window.addEventListener("bm-toast", f);
    return () => {
      window.removeEventListener("bm-toast", f);
      clearTimeout(t);
    };
  }, []);
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 top-4 z-[60] flex justify-center"
    >
      {m && (
        <p className="bg-navy-deep flex items-center gap-2 rounded-lg px-4 py-3 font-semibold text-white shadow-lg">
          <CheckCircle2 className="size-5 text-[#8fd6ae]" aria-hidden />
          {m}
        </p>
      )}
    </div>
  );
}
