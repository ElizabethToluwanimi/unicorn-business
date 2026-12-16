import type { Metadata } from "next";
import { ResendForm } from "@/components/auth-forms";
export const metadata: Metadata = { title: "Check your email" };
export default async function Page({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const { email = "" } = await searchParams;
  return (
    <>
      <h1 className="text-navy text-2xl font-extrabold">Check your email</h1>
      <p className="text-muted mt-2 mb-5">
        We sent a link to <strong className="text-ink">{email || "your email address"}</strong>. Open it to confirm your
        account. If you cannot see it, look in your spam folder.
      </p>
      {email && <ResendForm email={email} />}
    </>
  );
}
