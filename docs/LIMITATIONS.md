# Known limitations

## Needed before going live

| Credential                                                    | Switches on                                     | Without it                                                                          |
| ------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------- |
| Supabase URL and anon key                                     | Everything                                      | The app does not run                                                                |
| Email sender (SMTP) in Supabase                               | Reliable confirmation and reset emails          | Very few emails are sent                                                            |
| Gemini or OpenAI key                                          | Reading notebook and receipt photos; AI wording | Photos are stored and the owner types what they say. Notes and questions still work |
| Paystack secret key, plan codes and Supabase service role key | Buying plans                                    | Billing says payment is not switched on                                             |

A privacy policy and terms of service are also needed. BizMind stores customers' names, phone numbers and debts, so get advice on Nigeria's data protection law.

## Not built

- Adding staff to a business. The roles work in the database, but there is no invitation screen.
- Offline recording, WhatsApp sending, bank and POS connections, multi-currency and forecasting.
- Account or business deletion from the app.
- Push or email alerts. Alerts refresh when Home or Alerts is opened.
- Two-step sign-in for administrators.

## Behaviour to know about

- Currency is chosen when a business is created and cannot be changed.
- Backdated records use today's average cost.
- Imported and scanned past sales leave current stock alone unless the owner ticks the box.
- Voice notes use the browser's own speech recognition. It works in Chrome on Android, varies elsewhere, and sends audio to the browser's maker.
- Imports take up to 2,000 rows and files up to 4 MB.
- If one owner pays for two businesses, Paystack renewals are matched by customer, so a renewal could be applied to the wrong one. Use one paid business per owner for now.
- Paid periods are counted as one month from payment.
- ExcelJS is no longer updated often. Two of its inner packages are pinned to patched versions in `package.json`.
