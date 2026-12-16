# API

## Database functions

Called through Supabase as the signed-in user. `b` is the business id. Rule violations return code `P0001`, a sentence safe to show, and a `hint` such as `INSUFFICIENT_STOCK`, `CUSTOMER_REQUIRED`, `DUPLICATE`, `HAS_DEPENDENTS`, `LIMIT` or `FORBIDDEN`.

| Function                                                                                               | Purpose                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `record_transaction(b, kind, p)`                                                                       | Posts a sale, expense, customer_payment, debt, stock_purchase, supplier_payment, stock_adjustment, refund, other_income or debt_writeoff |
| `void_transaction(b, txn, reason)`                                                                     | Reverses a record and keeps it in history                                                                                                |
| `update_transaction_details(b, txn, new_notes, new_due)`                                               | Changes a note or due date                                                                                                               |
| `save_product(b, p)`, `archive_record(b, entity, rid, archive)`                                        | Products, and archiving products, customers or suppliers                                                                                 |
| `save_quotation`, `set_quotation_status`, `duplicate_quotation`, `convert_quotation`                   | Quotations                                                                                                                               |
| `save_invoice`, `issue_invoice`, `invoice_from_sale`, `void_invoice`                                   | Invoices                                                                                                                                 |
| `confirm_extraction`, `reject_extraction`, `commit_import`                                             | Scanning and importing                                                                                                                   |
| `report_summary`, `report_series`, `report_products`, `report_expenses`, `report_stock`, `export_data` | Reports for a date range `f` to `t`                                                                                                      |
| `search_transactions`, `get_transaction`                                                               | Activity list and detail                                                                                                                 |
| `refresh_alerts`, `get_usage`, `consume_usage`, `hit_rate_limit`                                       | Alerts and limits                                                                                                                        |
| `admin_overview`, `admin_list`, `admin_action`                                                         | Administrators only                                                                                                                      |
| `apply_paystack_event`                                                                                 | Service role only                                                                                                                        |

Example sale:

```json
{
  "date": "2026-09-12",
  "customer_name": "Sarah",
  "amount_paid": 40000,
  "payment_method": "Cash",
  "due_date": "2026-09-26",
  "idempotency_key": "a new UUID for each form",
  "items": [{ "product_id": "…", "quantity": 2, "unit_price": 30000 }]
}
```

Useful options: `corrects_id` with `correction_reason`, `allow_negative`, and `adjust_stock: false` for past records.

Views: `customer_balances`, `supplier_balances`, `debts`, `product_list`, `invoice_list`.

## HTTP routes

All except the webhook need a signed-in session. Errors are `{ "error": "sentence", "code": "…" }`.

| Route                                            | Purpose                                                                                                    |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `POST /api/scan`                                 | Upload `file` (JPG, PNG, WebP or PDF, 4 MB) with `kind` = notebook or receipt. Returns `{ id, existing? }` |
| `POST /api/scan/{id}/process`                    | Read the document. Returns `{ ok, found }`                                                                 |
| `GET /api/files/{id}`                            | A stored original, or `logo`                                                                               |
| `POST /api/import/parse`                         | Upload an .xlsx or .csv. Returns its sheets                                                                |
| `GET /api/export?from&to&what&format`            | Download. `what`: all, sales, expenses, customers, inventory, suppliers. `format`: xlsx, csv               |
| `GET /api/documents/{quotation or invoice}/{id}` | PDF. Add `?download` to save it                                                                            |
| `POST /api/paystack/webhook`                     | Paystack events, verified by signature                                                                     |
