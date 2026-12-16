-- Accounts created before the tables existed have no profile, so they could not create a business.
-- This adds the missing profiles, and makes create_business add one if it is ever missing. Safe to run more than once.
insert into public.profiles (id, full_name, email, phone)
select u.id, left(coalesce(u.raw_user_meta_data->>'full_name',''),120), u.email, left(u.raw_user_meta_data->>'phone',30)
from auth.users u on conflict (id) do nothing;

create or replace function public.create_business(p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare bid uuid; uid uuid := auth.uid();
begin
  if uid is null or exists (select 1 from profiles where id = uid and suspended_at is not null) then
    perform private.fail('Sign in to continue.', 'FORBIDDEN'); end if;
  insert into profiles (id,full_name,email,phone)
  select u.id, left(coalesce(u.raw_user_meta_data->>'full_name',''),120), u.email, left(u.raw_user_meta_data->>'phone',30)
  from auth.users u where u.id = uid on conflict (id) do nothing;
  if (select count(*) from businesses where owner_id = uid) >= 5 then perform private.fail('You can create up to 5 businesses.'); end if;
  if private.txt(p,'name') is null then perform private.fail('Enter your business name.'); end if;
  insert into businesses (owner_id,name,category,location,currency,description,phone,email)
  values (uid,private.txt(p,'name'),coalesce(private.txt(p,'category'),'Other'),private.txt(p,'location'),
    coalesce(private.txt(p,'currency'),'NGN'),private.txt(p,'description'),private.txt(p,'phone'),private.txt(p,'email')) returning id into bid;
  insert into business_members (business_id,user_id,role) values (bid,uid,'owner');
  insert into subscriptions (business_id,plan_code,status) values (bid,'free','active');
  perform private.audit(bid,'create','business',bid,null,p);
  return bid;
end $$;

-- Tell Supabase's API to notice the new tables and functions now.
notify pgrst, 'reload schema';
