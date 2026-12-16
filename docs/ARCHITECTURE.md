# Architecture

## The main decision

**Financial rules live in Postgres, not in the web app.** A sale touches stock, cost, cash, customer debt and history. One database function does all of it in one transaction, so it all happens or none of it does. Users have no direct write access to any financial table, so a bug or an attacker in the web layer cannot post an unbalanced record.

```
Browser  ->  Server action or route (checks session, checks shape)
         ->  Supabase, as the signed-in user
         ->  record_transaction(), save_invoice() ...   (checks membership, role and every rule)
         ->  tables, protected by row-level security and constraints
```

## How each figure is calculated

| Figure                    | Definition                                                                                                                    |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Sales (revenue)           | Sales in the period, after discounts, plus delivery charges, minus refunds. Tax, old balances and voided records are left out |
| Cost of goods sold        | Cost frozen on each sold item, minus the cost of returned goods put back in stock                                             |
| Gross profit              | Sales minus cost of goods sold. Sales with no known cost are left out and shown separately, never treated as pure profit      |
| Expenses                  | Recorded running costs, plus written-off debts. Stock purchases are never expenses                                            |
| Operating result          | Gross profit minus expenses                                                                                                   |
| Money received / paid out | Rows in `payments`, the single cash ledger                                                                                    |
| Customers owe             | Total minus paid minus credited, over every unsettled sale and old balance                                                    |
| Stock value               | Current quantity times average cost                                                                                           |

All of these come from one function, `report_summary`. The dashboard, reports, exports, goals, health page and Ask My Business all read it.

**Costing: weighted average, perpetual.** A purchase re-averages: `(old quantity × old average + bought × price) / new quantity`. A sale leaves at the current average. Editing a product's cost price revalues stock on hand but not past sales. If stock was at or below zero, the next purchase sets the cost.

**Backdated records** use the average at the time they are entered, not a recalculated history.

## Corrections

Nothing financial is edited or deleted. A correction voids the original with a reason and posts the replacement in one step, linked to it. Voiding reverses stock at the original cost. Records that others depend on (a sale with later payments or a refund) must be unwound in order. `audit_logs` and `inventory_movements` reject updates, even from the engine.

## Documents

An invoice is a document over a sale. Issuing a draft records the sale once. An invoice made from an existing sale only links to it. Later payments are debt collection. Quotations never touch the books. Numbers come from a locked counter row, so they cannot collide.

## Scanning

1. The photo is shrunk in the browser, checked by its actual bytes, and stored before anything else.
2. A vision model returns structured records, with nulls for anything it cannot see.
3. Our code checks the sums, dates and missing values, and flags doubts.
4. A person confirms each record. `confirm_extraction` posts it and marks it confirmed together.

A vision model was chosen over classic OCR because notebooks have no fixed layout and need interpreting, not only transcribing. Typed or spoken notes also have a built-in reader that needs no AI.

## Ask My Business

Question -> type of question (rules first, AI only if the rules do not recognise it) -> figures from database functions -> a complete answer from a template -> optional AI rewording. Any number in the rewording that is not in the verified answer causes it to be thrown away. The AI never sees the database.

## Security

- Row-level security on every table, plus composite `(business_id, id)` foreign keys that make cross-business links impossible.
- Roles: owner, manager, staff. Staff can record but cannot void, correct, change stock counts or prices, or import.
- The service role key is used only for Paystack billing.
- Administrators see accounts and usage. No admin function returns a business's sales, customers or balances.
- Also: rate limits, file checks by content, content security policy, origin checks on uploads, signed webhooks, quoted CSV cells, and redirects limited to this site.

## Offline later

Every record already carries a unique key made on the device, and a repeated key returns the first result. An offline queue can be added without changing the database.

## Deviations from the brief

- **Extra tables** were needed for correct accounting: purchases and their items, refunds and their items, document counters, plans, payments for plans, usage counters and support tickets.
- **Extra record types:** old balance, supplier payment and debt written off.
- **shadcn/ui style, written by hand** on the same Radix parts, because its installer could not be reached from the build environment.
- **Font:** Plus Jakarta Sans, because Manrope has no ₦ sign.
