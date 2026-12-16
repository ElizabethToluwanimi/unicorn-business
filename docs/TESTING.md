# Testing

```
npm test              unit and database tests. Needs Postgres 15+ installed (or TEST_DATABASE_URL pointing at an EMPTY database)
npm run test:e2e      production build, then a real browser. Run `npx playwright install chromium` first
```

On macOS, set `PG_BIN` if Postgres is not found. Without Postgres, `npm run test:unit` still works.

| Suite         | Covers                                                                                                                                                                                                                                                                                                                           |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit (24)     | Amounts, dates, periods, note reading, checks on AI output, question understanding, invented-number guard, health rules, import mapping, Excel and CSV output, AI provider requests                                                                                                                                              |
| Database (40) | Cash, credit, partial and multi-item sales; discounts; refunds; voids; corrections; write-offs; weighted average cost; simultaneous sales; numbering; imports; alerts; plan limits; Paystack events; isolation between businesses on every table and function; roles; admin privacy                                              |
| Browser (11)  | Registration to password reset; recording through to the dashboard; overselling; the brief's handwritten example; scanning, unreadable pages, AI outage and duplicates; import and export; quotation to paid invoice with PDFs; questions; break-in attempts; admin and webhooks; 35 screens at phone, tablet and desktop widths |

To check that the tests can fail, four deliberate faults were put into the SQL (payment allocation, averaging, refunds in revenue, one open security policy). Each was caught.

## What these tests do not prove

- **Supabase:** browser tests use the real migrations on real Postgres, but Supabase's own sign-in, API and storage servers are replaced by a small stand-in (`tests/support/supabase-standin.mjs`).
- **AI:** replies are scripted. Reading real handwriting has not been measured.
- **Paystack:** webhooks are signed and checked, but no real payment has been made.
- **Email, Vercel, Safari and real phones:** not tested.

## Check these by hand after connecting your accounts

1. Register with a real email, confirm, sign out, reset the password.
2. Record a credit sale, then a payment. Check Home.
3. Photograph a notebook page, review it, confirm it.
4. Upload a logo. Create, download and share a quotation PDF.
5. Download a month to Excel and open it.
6. Register a second account. Confirm it sees nothing from the first.
7. Make a Paystack test payment.
