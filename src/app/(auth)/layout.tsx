import Link from "next/link";
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 py-8 sm:justify-center">
      <Link href="/" className="text-navy mb-8 text-2xl font-extrabold">
        BizMind
      </Link>
      <div className="border-line rounded-xl border bg-white p-5 sm:p-7">{children}</div>
    </main>
  );
}
