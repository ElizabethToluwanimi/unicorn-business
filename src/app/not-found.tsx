import Link from "next/link";
import { Button } from "@/components/ui/button";
export default function NotFound() {
  return (
    <main className="mx-auto max-w-md px-5 py-20">
      <h1 className="text-navy text-2xl font-extrabold">We could not find that</h1>
      <p className="text-muted mt-2">It may have been moved, or it belongs to a different business.</p>
      <Button asChild className="mt-5">
        <Link href="/home">Go to Home</Link>
      </Button>
    </main>
  );
}
