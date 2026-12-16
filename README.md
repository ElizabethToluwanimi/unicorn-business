# BizMind

Record what happened. Know how your business is doing.

Mobile-first record-keeping for Nigerian small businesses: sales, expenses, stock, customer debts, quotations, invoices, notebook scanning, and plain-language answers.

**Stack:** Next.js 16, React 19, TypeScript, Tailwind 4, Supabase (Postgres, Auth, Storage), Recharts, ExcelJS, React-PDF, Gemini or OpenAI, Paystack.

## Start here

| Document                                     | What it covers                                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [docs/SETUP.md](docs/SETUP.md)               | Install, connect Supabase, deploy to Vercel, switch on AI and Paystack, make yourself an admin |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it fits together, how every figure is calculated, decisions and why                        |
| [docs/API.md](docs/API.md)                   | Database functions and HTTP routes                                                             |
| [docs/TESTING.md](docs/TESTING.md)           | What is tested, how to run it, what is not tested                                              |
| [docs/LIMITATIONS.md](docs/LIMITATIONS.md)   | Known limits, and the credentials needed to go live                                            |

## Commands

```
npm install            npm run dev             npm run build
npm test               npm run test:e2e        npm run typecheck        npm run lint
npm run eval:handwriting                       measure scanning accuracy on your own photos
```

## Layout

```
supabase/migrations   Tables, posting engine, reports, security. Run in order.
supabase/seed.sql     Invented sample records, for development only.
src/app               Pages, server actions, HTTP routes
src/components        Screens and shared interface pieces
src/lib               Formatting, periods, scanning, questions, spreadsheets, PDFs, billing
tests                 unit, db (real Postgres), e2e (real browser)
```
