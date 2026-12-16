"use client";
import { Button } from "@/components/ui/button";
export default function ErrorScreen({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto max-w-md px-5 py-20">
      <h1 className="text-navy text-2xl font-extrabold">This page did not load</h1>
      <p className="text-muted mt-2">Your records are safe. Check your connection, then try again.</p>
      <div className="mt-5 flex gap-3">
        <Button onClick={reset}>Try again</Button>
        <Button asChild variant="outline">
          <a href="/home">Go to Home</a>
        </Button>
      </div>
      {error.digest && <p className="text-muted mt-6 text-sm">Reference for support: {error.digest}</p>}
    </main>
  );
}
