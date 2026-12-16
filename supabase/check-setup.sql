-- Shows which setup files have been run. Changes nothing. Paste into the Supabase SQL Editor and press Run.
select file, case when done then 'Done' else 'NOT RUN YET' end as status from (values
  (1, '20260101000001_schema.sql',          to_regclass('public.app_settings') is not null),
  (2, '20260101000002_engine.sql',          to_regprocedure('public.void_invoice(uuid,uuid,text)') is not null),
  (3, '20260101000003_reports.sql',         to_regprocedure('public.get_transaction(uuid,uuid)') is not null),
  (4, '20260101000004_security.sql',        exists (select 1 from pg_trigger where tgname = 'on_auth_user_created')),
  (5, '20260101000005_repair_profiles.sql', coalesce((select pg_get_functiondef(to_regprocedure('public.create_business(jsonb)')) like '%from auth.users%'), false))
) as t(n, file, done) order by n;
