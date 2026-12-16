-- Row-level security and privileges. Start from nothing, then grant only what the app needs.

-- A profile is created with every account.
create function private.handle_new_user() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into profiles (id,full_name,email,phone) values (new.id,left(coalesce(new.raw_user_meta_data->>'full_name',''),120),new.email,left(new.raw_user_meta_data->>'phone',30));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.handle_new_user();

create function private.sync_email() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin update profiles set email=new.email, updated_at=now() where id=new.id; return new; end $$;
create trigger on_auth_user_email after update of email on auth.users for each row execute function private.sync_email();

create function private.touch() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
do $$ declare t text; begin
  foreach t in array array['profiles','businesses','customers','suppliers','uploaded_documents','business_goals'] loop
    execute format('create trigger touch before update on public.%I for each row execute function private.touch()',t); end loop; end $$;

-- Who changed a customer, supplier or business profile, and what it was before.
create function private.audit_row() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.audit(case tg_table_name when 'businesses' then (to_jsonb(new)->>'id')::uuid else (to_jsonb(new)->>'business_id')::uuid end,
    'update',tg_table_name,new.id,to_jsonb(old),to_jsonb(new)); return new;
end $$;
create trigger audit after update on public.customers for each row when (old.* is distinct from new.*) execute function private.audit_row();
create trigger audit after update on public.suppliers for each row when (old.* is distinct from new.*) execute function private.audit_row();
create trigger audit after update on public.businesses for each row when (old.* is distinct from new.*) execute function private.audit_row();

-- The audit history and posted stock movements can never be edited, even by the engine.
create function private.immutable() returns trigger language plpgsql as $$ begin raise exception 'This history cannot be changed.'; end $$;
create trigger immutable before update on public.audit_logs for each row execute function private.immutable();
create trigger immutable before update on public.inventory_movements for each row execute function private.immutable();

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public;
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke all on tables from anon, authenticated;

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema private to authenticated, service_role;
grant execute on function private.my_businesses(), private.my_role(uuid), private.is_admin(), private.require_member(uuid,text[]), private.business_today(uuid),
  private.txt(jsonb,text), private.num(jsonb,text,numeric), private.fail(text,text) to authenticated;
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Every table: RLS on. Business tables: members can read their own business only.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname='public' loop execute format('alter table public.%I enable row level security',t); end loop;
  foreach t in array array['product_categories','suppliers','customers','products','transactions','sales','sale_items','refunds','refund_items','expenses','purchases','purchase_items',
    'payments','inventory_movements','quotations','quotation_items','invoices','invoice_items','uploaded_documents','document_extractions','import_batches','import_rows',
    'ai_interactions','notifications','business_goals','subscription_payments','audit_logs','business_members','usage_counters'] loop
    execute format('create policy member_read on public.%I for select to authenticated using (business_id in (select private.my_businesses()))',t);
    execute format('grant select on public.%I to authenticated',t);
  end loop; end $$;

create policy own_profile on public.profiles for select to authenticated using (id=(select auth.uid()));
create policy edit_profile on public.profiles for update to authenticated using (id=(select auth.uid())) with check (id=(select auth.uid()));
grant select, update (full_name,phone) on public.profiles to authenticated;

create policy member_read on public.businesses for select to authenticated using (id in (select private.my_businesses()));
create policy manager_update on public.businesses for update to authenticated using (private.my_role(id) in ('owner','manager')) with check (private.my_role(id) in ('owner','manager'));
grant select, update (name,category,location,description,address,phone,email,registration_info,logo_path,default_terms,quote_validity_days,open_days,notification_prefs) on public.businesses to authenticated;

-- Directory records hold no money, so members may write them directly.
create policy member_insert on public.customers for insert to authenticated with check (business_id in (select private.my_businesses()));
create policy member_update on public.customers for update to authenticated using (business_id in (select private.my_businesses())) with check (business_id in (select private.my_businesses()));
grant insert (business_id,name,phone,email,address,notes), update (name,phone,email,address,notes) on public.customers to authenticated;
create policy member_insert on public.suppliers for insert to authenticated with check (business_id in (select private.my_businesses()));
create policy member_update on public.suppliers for update to authenticated using (business_id in (select private.my_businesses())) with check (business_id in (select private.my_businesses()));
grant insert (business_id,name,phone,email,address,products_supplied), update (name,phone,email,address,products_supplied) on public.suppliers to authenticated;

create policy goals_write on public.business_goals for all to authenticated using (private.my_role(business_id) in ('owner','manager')) with check (private.my_role(business_id) in ('owner','manager'));
grant insert (business_id,month,metric,target), update (business_id,month,metric,target), delete on public.business_goals to authenticated;
create policy mark_read on public.notifications for update to authenticated using (business_id in (select private.my_businesses())) with check (business_id in (select private.my_businesses()));
grant update (read_at) on public.notifications to authenticated;

-- Scans: the app may add what it read, but only confirm_extraction can turn it into a record.
create policy member_insert on public.uploaded_documents for insert to authenticated with check (business_id in (select private.my_businesses()) and created_by=(select auth.uid()));
create policy member_update on public.uploaded_documents for update to authenticated using (business_id in (select private.my_businesses())) with check (business_id in (select private.my_businesses()));
grant insert (business_id,kind,storage_path,file_name,mime_type,size_bytes,sha256,raw_text,status,created_by), update (raw_text,status,error,provider) on public.uploaded_documents to authenticated;
create policy member_insert on public.document_extractions for insert to authenticated with check (business_id in (select private.my_businesses()) and status='pending');
create policy clear_unreviewed on public.document_extractions for delete to authenticated using (business_id in (select private.my_businesses()) and status='pending');
grant insert (business_id,document_id,position,kind,data,confidence), delete on public.document_extractions to authenticated;
create policy member_insert on public.ai_interactions for insert to authenticated with check (business_id in (select private.my_businesses()) and user_id=(select auth.uid()));
grant insert (business_id,user_id,kind,question,intent,answer,facts,provider,model,input_tokens,output_tokens,ok) on public.ai_interactions to authenticated;

create policy read_plans on public.plans for select to anon, authenticated using (active);
grant select on public.plans to anon, authenticated;
create policy read_settings on public.app_settings for select to anon, authenticated using (true);
grant select on public.app_settings to anon, authenticated;
create policy own_subscription on public.subscriptions for select to authenticated using (business_id in (select private.my_businesses()));
grant select (id,business_id,plan_code,status,current_period_start,current_period_end,cancel_at_period_end) on public.subscriptions to authenticated;
create policy own_tickets on public.support_tickets for select to authenticated using (user_id=(select auth.uid()));
create policy open_ticket on public.support_tickets for insert to authenticated with check (user_id=(select auth.uid()) and (business_id is null or business_id in (select private.my_businesses())));
grant select, insert (business_id,user_id,subject,message) on public.support_tickets to authenticated;
create policy self_admin on public.platform_admins for select to authenticated using (user_id=(select auth.uid()));
grant select on public.platform_admins to authenticated;
-- document_counters, webhook_events, system_errors: no policies, so no direct access.

grant select on public.customer_balances, public.supplier_balances, public.debts, public.product_list, public.invoice_list to authenticated;

do $$ declare f record; begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in
    ('record_transaction','void_transaction','update_transaction_details','save_product','archive_record','create_business','confirm_extraction','reject_extraction','commit_import',
     'save_quotation','set_quotation_status','duplicate_quotation','save_invoice','convert_quotation','issue_invoice','invoice_from_sale','void_invoice',
     'report_summary','report_series','report_products','report_expenses','report_stock','export_data','get_transaction','search_transactions','refresh_alerts','get_usage','consume_usage',
     'hit_rate_limit','log_system_error','admin_overview','admin_list','admin_action') loop
    execute format('grant execute on function %s to authenticated',f.sig); end loop; end $$;

-- ---------------------------------------------------------------- file storage
-- Private buckets. Paths start with the business id, which the policies check.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types) values
  ('documents','documents',false,4194304,array['image/jpeg','image/png','image/webp','application/pdf']),
  ('logos','logos',false,1048576,array['image/jpeg','image/png']) on conflict (id) do nothing;
create policy "members read own files" on storage.objects for select to authenticated
  using (bucket_id in ('documents','logos') and (storage.foldername(name))[1] in (select x::text from private.my_businesses() x));
create policy "members add own files" on storage.objects for insert to authenticated
  with check (bucket_id in ('documents','logos') and (storage.foldername(name))[1] in (select x::text from private.my_businesses() x));
-- No update or delete policy: the original image of a scanned record stays available for checking.
