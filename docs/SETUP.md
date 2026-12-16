# Setup and deployment

You need Node 22 or newer, a Supabase project and, to go live, a Vercel account.

## 1. Database

Create a Supabase project. Then either:

- **Dashboard (easiest):** open SQL Editor, paste in all of `supabase/setup-all.sql` and press Run once. It finishes by listing five files marked Done, or
- **Command line:** `npx supabase link --project-ref YOUR_REF`, then `npx supabase db push`.

**Do this before anyone registers.** To see which files have been run, run `supabase/check-setup.sql` in the SQL Editor.

This creates the tables, rules, functions, security policies and two private storage buckets.

## 2. Sign-in settings (Supabase > Authentication)

1. **URL Configuration:** set Site URL to your address, and add `https://YOUR-DOMAIN/auth/confirm**` and `http://localhost:3000/auth/confirm**` to Redirect URLs.
2. **Email provider:** keep "Confirm email" on. Set the minimum password length to 8.
3. **Email templates (recommended):** so links also work when opened on another device, set the link in "Confirm signup" to
   `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=signup` and in "Reset password" to `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=recovery`.
4. **SMTP:** connect your own email sender before launch. Supabase's built-in one is for testing and is heavily limited.

## 3. Run it

```
npm install
cp .env.example .env.local      # fill in the three required values
npm run dev
```

Open http://localhost:3000, register, confirm by email and create a business. For sample records, put your email in `supabase/seed.sql` and run it in the SQL Editor. It refuses to run on a business that already has records.

## 4. Make yourself an administrator

There is deliberately no screen for this. In the SQL Editor:

```sql
insert into public.platform_admins (user_id) select id from public.profiles where email = 'you@example.com';
```

"BizMind admin" then appears under More.

## 5. Deploy

1. Push this folder to a GitHub repository and import it in Vercel. No build settings need changing.
2. Add the variables from `.env.example`, with `NEXT_PUBLIC_SITE_URL` set to your real address. Redeploy after changing any `NEXT_PUBLIC_` value.
3. Pick a Vercel region close to your Supabase region. Each page makes several database calls.
4. Page reading can take up to a minute. Check that your Vercel plan allows functions to run for 120 seconds.

Keep development and production apart: two Supabase projects, two sets of keys. Turn on backups (daily or point-in-time) in Supabase before real customers use it.

## 6. Switch on scanning and AI

Set `GEMINI_API_KEY` or `OPENAI_API_KEY` (or both: the second is used if the first fails). Optionally set `GEMINI_MODEL` or `OPENAI_MODEL`; providers rename and retire models, so confirm the name in their documentation.

**Measure accuracy before launch.** Photograph 20 or more real notebook pages, follow the notes at the top of `scripts/eval-handwriting.ts`, and run `npm run eval:handwriting`. The most important figure is how many mistakes were _not_ flagged for review.

Use a paid API account: free tiers may allow the provider to use submitted content, and these pages hold customers' names and debts.

## 7. Switch on Paystack

1. Set `PAYSTACK_SECRET_KEY` and `SUPABASE_SERVICE_ROLE_KEY`.
2. In Paystack, create a monthly plan for Pro and for Business. Paste each `PLN_...` code into Admin > Plans, with the same price. Without a plan code, a payment buys one month and does not renew.
3. Set the webhook URL to `https://YOUR-DOMAIN/api/paystack/webhook`.
4. Make a test payment with test keys and confirm that the plan changes on the billing page.

The prices in the first migration (₦5,000 and ₦12,000) are placeholders. Set your own in Admin > Plans.
