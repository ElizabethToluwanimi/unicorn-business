import type { Metadata } from "next";
import { LoginForm } from "@/components/auth-forms";
export const metadata: Metadata = { title: "Sign in" };
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string; link?: string }> }) {
  const q = await searchParams;
  return (
    <>
      <h1 className="text-navy mb-5 text-2xl font-extrabold">Sign in</h1>
      <LoginForm
        next={q.next}
        notice={
          q.link === "expired" ? "That link has expired or was already used. Sign in, or ask for a new one." : undefined
        }
      />
    </>
  );
}
