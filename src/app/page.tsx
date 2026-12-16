import Link from "next/link";
import { Button } from "@/components/ui/button";
const Row = ({ a, b, tone }: { a: string; b: string; tone?: string }) => (
  <div className="border-line flex justify-between gap-4 border-b py-2 last:border-0">
    <dt className="text-muted">{a}</dt>
    <dd className={`font-semibold ${tone ?? ""}`}>{b}</dd>
  </div>
);
export default function Landing() {
  return (
    <div className="bg-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
        <span className="text-navy text-xl font-extrabold">BizMind</span>
        <nav aria-label="Account" className="flex gap-2">
          <Button asChild variant="quiet" size="sm">
            <Link href="/login">Sign in</Link>
          </Button>
          <Button asChild size="sm" className="max-sm:hidden">
            <Link href="/register">Create account</Link>
          </Button>
        </nav>
      </header>
      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-8 pb-16 lg:grid-cols-[1fr_1.05fr] lg:pt-16 lg:pb-24">
          <div>
            <h1 className="text-navy max-w-xl text-[2.5rem] leading-[1.08] font-extrabold tracking-tight sm:text-6xl">
              Record what happened. Know how your business is doing.
            </h1>
            <p className="text-muted mt-5 max-w-lg text-lg">
              You don&apos;t need to understand accounting. Write down your sales, expenses and debts the way you
              already do, and BizMind works out what they mean.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button asChild>
                <Link href="/register">Create a free account</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/login">Sign in</Link>
              </Button>
            </div>
          </div>
          <figure
            className="grid items-center sm:grid-cols-[1fr_1.15fr]"
            aria-label="A handwritten note, and the records BizMind makes from it"
          >
            <div
              className="font-hand -rotate-2 border border-[#d5dbe4] pt-9 pr-4 pb-7 pl-12 text-[1.75rem] leading-9 text-[#26408b] shadow-[0_10px_30px_rgba(12,28,56,.14)] sm:-mr-5"
              style={{
                backgroundColor: "#fffefb",
                backgroundImage:
                  "linear-gradient(90deg,transparent 2.2rem,#e9a3a3 2.2rem,#e9a3a3 calc(2.2rem + 1.5px),transparent calc(2.2rem + 1.5px)),repeating-linear-gradient(#fffefb 0 calc(2.25rem - 1px),#c9d6ea calc(2.25rem - 1px) 2.25rem)",
              }}
            >
              Sept 12
              <br />
              Sarah 2 dresses 60k
              <br />
              paid 40k
              <br />
              transport 3k
              <br />
              &nbsp;
            </div>
            <div className="relative z-10 -mt-5 space-y-3 sm:mt-10">
              <div className="border-line rounded-xl border bg-white p-4 shadow-[0_10px_30px_rgba(12,28,56,.12)]">
                <p className="font-bold">Sale to Sarah</p>
                <dl className="mt-1 text-sm">
                  <Row a="2 dresses" b="₦60,000" />
                  <Row a="Paid" b="₦40,000" tone="text-good" />
                  <Row a="Sarah still owes" b="₦20,000" tone="text-bad" />
                </dl>
              </div>
              <div className="border-line rounded-xl border bg-white p-4 shadow-[0_10px_30px_rgba(12,28,56,.12)]">
                <p className="font-bold">Transport expense</p>
                <dl className="mt-1 text-sm">
                  <Row a="12 September" b="₦3,000" />
                </dl>
              </div>
            </div>
          </figure>
        </section>
        <section className="bg-navy text-white">
          <div className="mx-auto max-w-6xl px-5 py-16">
            <h2 className="max-w-2xl text-3xl font-extrabold tracking-tight">From your notebook to a clear answer</h2>
            <ol className="mt-9 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["Capture", "Type it, say it, snap a notebook page or receipt, or bring in an Excel file."],
                ["Organize", "Each line becomes a sale, expense, payment or debt. You check it before it is saved."],
                [
                  "Understand",
                  "See sales, profit, debts and stock for any day, week or month, worked out from your own records.",
                ],
                ["Act", "Know who to remind, what to restock and which cost is growing."],
              ].map(([t, d]) => (
                <li key={t} className="border-t-[3px] border-double border-[#7f9cc9] pt-4">
                  <h3 className="text-xl font-bold">{t}</h3>
                  <p className="mt-2 text-[#cdd8ea]">{d}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>
        <section className="mx-auto grid max-w-6xl gap-10 px-5 py-16 lg:grid-cols-2">
          <div>
            <h2 className="text-navy text-3xl font-extrabold tracking-tight">
              Sales are not the same as money in hand
            </h2>
            <p className="text-muted mt-4 max-w-lg text-lg">
              When a customer takes goods and pays later, that is a sale, but it is not cash yet. BizMind keeps the two
              apart, so you always know what you sold, what you received and who still owes you.
            </p>
          </div>
          <div>
            <h2 className="text-navy text-3xl font-extrabold tracking-tight">Your records stay yours</h2>
            <p className="text-muted mt-4 max-w-lg text-lg">
              Other businesses can never see your records. Download everything to Excel whenever you want, on every
              plan, including the free one.
            </p>
            <Button asChild className="mt-6">
              <Link href="/register">Create a free account</Link>
            </Button>
          </div>
        </section>
      </main>
      <footer className="border-line border-t">
        <p className="text-muted mx-auto max-w-6xl px-5 py-6 text-sm">
          BizMind. Built for small businesses in Nigeria.
        </p>
      </footer>
    </div>
  );
}
