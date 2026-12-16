-- Read models. These run as the caller, so row-level security applies on top of the membership check.

create view public.customer_balances with (security_invoker = true) as
select c.id, c.business_id, c.name, c.phone, c.email, c.address, c.notes, c.archived_at, c.created_at,
  coalesce(s.purchases,0) - coalesce(r.returned,0) as total_purchases,
  coalesce(s.orders,0)::int as sale_count,
  coalesce(p.paid,0) as total_paid,
  coalesce(s.outstanding,0) as outstanding,
  coalesce(s.overdue,0) as overdue,
  s.next_due, s.first_purchase, s.last_purchase
from customers c
left join lateral (
  select sum(total) filter (where not is_opening) purchases, count(*) filter (where not is_opening) orders,
    sum(outstanding) outstanding, sum(outstanding) filter (where due_date < (now() at time zone b.timezone)::date) overdue,
    min(due_date) filter (where outstanding > 0) next_due,
    min(sale_date) filter (where not is_opening) first_purchase, max(sale_date) filter (where not is_opening) last_purchase
  from sales x join businesses b on b.id = x.business_id where x.customer_id = c.id and x.business_id = c.business_id and not x.voided) s on true
left join lateral (
  select sum(f.net_amount + f.tax_amount) returned from refunds f join sales x on x.id = f.sale_id
  where x.customer_id = c.id and f.business_id = c.business_id and not f.voided) r on true
left join lateral (
  select sum(case direction when 'in' then amount else -amount end) paid from payments y
  where y.customer_id = c.id and y.business_id = c.business_id and not y.voided) p on true;

create view public.supplier_balances with (security_invoker = true) as
select s.*, coalesce(p.total,0) as total_purchases, coalesce(p.paid,0) as total_paid, coalesce(p.outstanding,0) as outstanding,
  coalesce(p.n,0)::int as purchase_count, p.last_purchase
from suppliers s left join lateral (
  select sum(total) total, sum(amount_paid) paid, sum(outstanding) outstanding, count(*) n, max(purchase_date) last_purchase
  from purchases x where x.supplier_id = s.id and x.business_id = s.business_id and not x.voided) p on true;

-- Every unsettled or settled credit sale and old balance, one row each.
create view public.debts with (security_invoker = true) as
select s.id, s.business_id, s.transaction_id, t.txn_no, t.description, s.customer_id, c.name as customer_name, c.phone as customer_phone,
  s.sale_date, s.due_date, s.is_opening, s.total, s.amount_paid, s.credited, s.outstanding,
  case when s.outstanding = 0 then 'paid'
    when s.due_date < (now() at time zone b.timezone)::date then 'overdue'
    when s.amount_paid > 0 or s.credited > 0 then 'partial' else 'due' end as status,
  case when s.outstanding > 0 and s.due_date < (now() at time zone b.timezone)::date
    then (now() at time zone b.timezone)::date - s.due_date end as days_overdue
from sales s join transactions t on t.id = s.transaction_id join customers c on c.id = s.customer_id join businesses b on b.id = s.business_id
where not s.voided and t.type in ('credit_sale','opening_balance');

-- The one definition of every headline figure in BizMind.
create function public.report_summary(b uuid, f date, t date) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare today date; o jsonb;
begin
  perform private.require_member(b); today := private.business_today(b);
  with s as (select * from sales where business_id=b and not voided and not is_opening and sale_date between f and t),
  r as (select * from refunds where business_id=b and not voided and refund_date between f and t),
  si as (select i.* from sale_items i join s on s.id=i.sale_id),
  ri as (select x.*, i.unit_cost item_cost from refund_items x join r on r.id=x.refund_id join sale_items i on i.id=x.sale_item_id),
  e as (select sum(amount) v from expenses where business_id=b and not voided and expense_date between f and t),
  p as (select coalesce(sum(amount) filter (where direction='in'),0) ci, coalesce(sum(amount) filter (where direction='out'),0) co,
          coalesce(sum(amount) filter (where purpose='other_income'),0) oi,
          coalesce(sum(amount) filter (where purpose='sale'),0) fc
        from payments where business_id=b and not voided and paid_on between f and t),
  a as (select
    coalesce((select sum(total-tax) from s),0) gross_sales, coalesce((select sum(net_amount) from r),0) refunds,
    coalesce((select sum(tax) from s),0) - coalesce((select sum(tax_amount) from r),0) tax,
    round(coalesce((select sum(quantity*unit_cost) from si),0) - coalesce((select sum(quantity*unit_cost) from ri where restocked),0),2) cogs,
    coalesce((select sum(net_amount) from si where unit_cost is null),0) - coalesce((select sum(net_amount) from ri where item_cost is null),0) uncosted),
  d as (select coalesce(sum(outstanding),0) owed, coalesce(sum(outstanding) filter (where due_date<today),0) overdue,
          count(distinct customer_id) filter (where outstanding>0) debtors, count(distinct customer_id) filter (where outstanding>0 and due_date<today) overdue_customers
        from sales where business_id=b and not voided),
  q as (select coalesce(round(sum(greatest(stock_qty,0)*avg_cost),2),0) v, count(*) filter (where stock_qty>0 and avg_cost is null) nocost,
          count(*) filter (where low_stock_threshold>0 and stock_qty<=low_stock_threshold or stock_qty<0) low
        from products where business_id=b and not is_service and archived_at is null)
  select jsonb_build_object('from',f,'to',t,
    'revenue',a.gross_sales-a.refunds,'gross_sales',a.gross_sales,'refunds',a.refunds,'tax_collected',a.tax,
    'cogs',a.cogs,'uncosted_revenue',a.uncosted,'gross_profit',a.gross_sales-a.refunds-a.uncosted-a.cogs,'profit_complete',a.uncosted=0,
    'operating_expenses',coalesce(e.v,0),'operating_result',a.gross_sales-a.refunds-a.uncosted-a.cogs-coalesce(e.v,0),
    'other_income',p.oi,'cash_in',p.ci,'cash_out',p.co,'net_cash',p.ci-p.co,'cash_from_customers',p.fc,
    'stock_purchases',coalesce((select sum(total) from purchases where business_id=b and not voided and purchase_date between f and t),0),
    'sale_count',(select count(*) from s),
    'transaction_count',(select count(*) from transactions where business_id=b and status='posted' and txn_date between f and t),
    'receivables',d.owed,'overdue',d.overdue,'debtors',d.debtors,'overdue_customers',d.overdue_customers,
    'inventory_value',q.v,'products_missing_cost',q.nocost,'low_stock_count',q.low,
    'payables',coalesce((select sum(outstanding) from purchases where business_id=b and not voided),0)) into o
  from a,e,p,d,q;
  return o;
end $$;

create function public.report_series(b uuid, f date, t date, bucket text default 'day') returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
begin
  perform private.require_member(b);
  if bucket not in ('day','week','month') then perform private.fail('Unknown period.'); end if;
  if t < f or t - f > 3700 then perform private.fail('Choose a shorter date range.'); end if;
  return (with k as (select distinct date_trunc(bucket,g)::date d from generate_series(f,t,'1 day') g),
  v as (
    select date_trunc(bucket,s.sale_date)::date d, i.net_amount + case when i.position=1 then s.charges else 0 end sales, 0::numeric exp,
      case when i.unit_cost is null then 0 else i.net_amount - i.quantity*i.unit_cost end + case when i.position=1 then s.charges else 0 end gp
    from sales s join sale_items i on i.sale_id=s.id where s.business_id=b and not s.voided and not s.is_opening and s.sale_date between f and t
    union all select date_trunc(bucket,r.refund_date)::date, -x.net_amount, 0,
      case when i.unit_cost is null then 0 else -x.net_amount + case when x.restocked then x.quantity*x.unit_cost else 0 end end
    from refunds r join refund_items x on x.refund_id=r.id join sale_items i on i.id=x.sale_item_id where r.business_id=b and not r.voided and r.refund_date between f and t
    union all select date_trunc(bucket,expense_date)::date, 0, amount, 0 from expenses where business_id=b and not voided and expense_date between f and t)
  select coalesce(jsonb_agg(jsonb_build_object('date',d,'sales',sales,'expenses',exp,'gross_profit',gp) order by d),'[]') from
    (select k.d, coalesce(sum(v.sales),0) sales, coalesce(sum(v.exp),0) exp, round(coalesce(sum(v.gp),0),2) gp from k left join v using (d) group by k.d) z);
end $$;

create function public.report_products(b uuid, f date, t date) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
begin
  perform private.require_member(b);
  return (with v as (
    select i.product_id, i.description, i.quantity q, i.net_amount net, i.quantity*i.unit_cost cost, i.unit_cost is null nocost
    from sales s join sale_items i on i.sale_id=s.id where s.business_id=b and not s.voided and not s.is_opening and s.sale_date between f and t
    union all select i.product_id, i.description, -x.quantity, -x.net_amount, case when x.restocked then -x.quantity*x.unit_cost else 0 end, i.unit_cost is null
    from refunds r join refund_items x on x.refund_id=r.id join sale_items i on i.id=x.sale_item_id where r.business_id=b and not r.voided and r.refund_date between f and t),
  g as (select coalesce(v.product_id::text, lower(v.description)) k, v.product_id, coalesce(max(p.name),max(v.description)) as name, coalesce(max(c.name),'Uncategorised') category,
      sum(q) quantity, sum(net) revenue, round(coalesce(sum(cost),0),2) cost, bool_or(nocost) missing_cost
    from v left join products p on p.id=v.product_id left join product_categories c on c.id=p.category_id group by 1,2)
  select coalesce(jsonb_agg(jsonb_build_object('product_id',product_id,'name',name,'category',category,'quantity',quantity,'revenue',revenue,
    'gross_profit',case when not missing_cost then revenue-cost end) order by revenue desc),'[]') from g);
end $$;

create function public.report_expenses(b uuid, f date, t date) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
begin
  perform private.require_member(b);
  return (select coalesce(jsonb_agg(jsonb_build_object('category',category,'amount',a,'count',n) order by a desc),'[]')
    from (select category, sum(amount) a, count(*) n from expenses where business_id=b and not voided and expense_date between f and t group by 1) z);
end $$;

create function public.report_stock(b uuid, f date, t date) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
begin
  perform private.require_member(b);
  return (with m as (select m.product_id, coalesce(o.kind,m.kind) kind, m.qty_delta q, m.moved_on d
      from inventory_movements m left join inventory_movements o on o.id=m.reverses_id where m.business_id=b and m.moved_on<=t),
  g as (select product_id, sum(q) filter (where d<f or kind='opening') opening, sum(q) filter (where d>=f and kind='purchase') purchased,
      -sum(q) filter (where d>=f and kind='sale') sold, sum(q) filter (where d>=f and kind='return') returned,
      sum(q) filter (where d>=f and kind='adjustment') adjusted, sum(q) closing from m group by 1)
  select coalesce(jsonb_agg(jsonb_build_object('product_id',p.id,'name',p.name,'sku',p.sku,'opening',coalesce(g.opening,0),'purchased',coalesce(g.purchased,0),
    'sold',coalesce(g.sold,0),'returned',coalesce(g.returned,0),'adjusted',coalesce(g.adjusted,0),'closing',coalesce(g.closing,0),'current',p.stock_qty,
    'cost_price',p.avg_cost,'selling_price',p.selling_price,'stock_value',round(greatest(p.stock_qty,0)*p.avg_cost,2)) order by p.name),'[]')
  from products p left join g on g.product_id=p.id where p.business_id=b and not p.is_service and (p.archived_at is null or p.stock_qty<>0));
end $$;

-- Returned as one JSON value so the API's row limit can never cut an export short.
create function public.export_data(b uuid, f date, t date) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
begin
  perform private.require_member(b);
  return jsonb_build_object(
    'business',(select jsonb_build_object('name',name,'currency',currency) from businesses where id=b),
    'summary',report_summary(b,f,t),
    'sales',(select coalesce(jsonb_agg(x order by x.date, x.txn_no, x.position),'[]') from (
      select s.sale_date date, t2.txn_no, c.name customer, i.description product, i.quantity, i.unit_price, i.net_amount + i.tax_amount as total, i.returned_qty returned, i.position,
        s.total sale_total, s.amount_paid, s.credited, s.outstanding, s.charges
      from sales s join transactions t2 on t2.id=s.transaction_id join sale_items i on i.sale_id=s.id left join customers c on c.id=s.customer_id
      where s.business_id=b and not s.voided and not s.is_opening and s.sale_date between f and t) x),
    'expenses',(select coalesce(jsonb_agg(x order by x.date, x.txn_no),'[]') from (
      select e.expense_date date, t2.txn_no, e.category, e.description, e.amount, coalesce(p.method,'No cash paid') payment_method
      from expenses e join transactions t2 on t2.id=e.transaction_id left join payments p on p.transaction_id=t2.id
      where e.business_id=b and not e.voided and e.expense_date between f and t) x),
    'customers',(select coalesce(jsonb_agg(x order by x.name),'[]') from (select name, phone, total_purchases, total_paid, outstanding, last_purchase
      from customer_balances where business_id=b) x),
    'inventory',report_stock(b,f,t),
    'suppliers',(select coalesce(jsonb_agg(x order by x.name),'[]') from (select name, phone, purchase_count, total_purchases, total_paid, outstanding, last_purchase
      from supplier_balances where business_id=b) x));
end $$;

create function public.search_transactions(b uuid, q jsonb default '{}', lim int default 30, off int default 0) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare term text := private.txt(q,'q');
begin
  perform private.require_member(b); lim := least(greatest(lim,1),200);
  if term is not null then term := '%' || replace(replace(replace(term,'\','\\'),'%','\%'),'_','\_') || '%'; end if;
  return (with v as (
    select t.id, t.txn_no, t.type, t.status, t.txn_date, t.amount, t.description, t.source, t.created_at, t.customer_id, c.name customer, sp.name supplier,
      s.outstanding, s.due_date, case when s.id is null then null when s.outstanding=0 then 'paid' when s.due_date<private.business_today(b) then 'overdue'
        when s.amount_paid>0 or s.credited>0 then 'partial' else 'unpaid' end payment_status
    from transactions t left join customers c on c.id=t.customer_id left join suppliers sp on sp.id=t.supplier_id left join sales s on s.transaction_id=t.id
    where t.business_id=b
      and (private.txt(q,'type') is null or t.type=q->>'type' or (q->>'type'='all_sales' and t.type in ('sale','credit_sale')))
      and (private.txt(q,'from') is null or t.txn_date>=(q->>'from')::date) and (private.txt(q,'to') is null or t.txn_date<=(q->>'to')::date)
      and (private.txt(q,'customer_id') is null or t.customer_id=(q->>'customer_id')::uuid)
      and (private.txt(q,'supplier_id') is null or t.supplier_id=(q->>'supplier_id')::uuid)
      and (private.txt(q,'min') is null or t.amount>=private.num(q,'min')) and (private.txt(q,'max') is null or t.amount<=private.num(q,'max'))
      and (private.txt(q,'product_id') is null or exists (select 1 from sale_items i where i.sale_id=s.id and i.product_id=(q->>'product_id')::uuid)
        or exists (select 1 from inventory_movements m where m.transaction_id=t.id and m.product_id=(q->>'product_id')::uuid))
      and (coalesce((q->>'voided')::boolean,true) or t.status='posted')
      and (term is null or t.description ilike term or t.txn_no ilike term or c.name ilike term or sp.name ilike term or t.notes ilike term
        or exists (select 1 from expenses e where e.transaction_id=t.id and e.category ilike term) or exists (select 1 from sale_items i where i.sale_id=s.id and i.description ilike term))),
  w as (select * from v where private.txt(q,'payment') is null or (payment_status=q->>'payment' and status='posted'))
  select jsonb_build_object('total',(select count(*) from w),'rows',coalesce((select jsonb_agg(z) from
    (select * from w order by txn_date desc, created_at desc limit lim offset greatest(off,0)) z),'[]')));
end $$;

-- ---------------------------------------------------------------- alerts
-- Each rule keeps one live alert. It re-alerts only when the situation gets worse, and closes itself when it clears.
create function private.put_alert(b uuid, r text, k text, sev text, ttl text, txt text, link text, mag numeric) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into notifications (business_id,rule,dedupe_key,severity,title,body,href,magnitude) values (b,r,k,sev,ttl,txt,link,mag)
  on conflict (business_id,dedupe_key) do update set severity=excluded.severity,title=excluded.title,body=excluded.body,href=excluded.href,
    read_at=case when notifications.resolved_at is not null or excluded.magnitude>notifications.magnitude then null else notifications.read_at end,
    magnitude=excluded.magnitude,resolved_at=null,updated_at=now() $$;

create function public.refresh_alerts(b uuid) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare pr jsonb; cur text; today date; n int; v numeric; w numeric; keys text[] := '{}'; r record; m0 date; started timestamptz := now();
begin
  perform private.require_member(b);
  select notification_prefs, trim(currency) into pr, cur from businesses where id=b;
  cur := case cur when 'NGN' then '₦' else cur||' ' end; today := private.business_today(b); m0 := date_trunc('month',today)::date;

  if coalesce((pr->>'overdue')::boolean,true) then
    select count(distinct customer_id), coalesce(sum(outstanding),0) into n,v from sales where business_id=b and not voided and outstanding>0 and due_date<today;
    if n>0 then keys:=keys||'overdue'::text; perform private.put_alert(b,'overdue','overdue','critical',
      format('%s %s overdue payments',n,case when n=1 then 'customer has' else 'customers have' end),format('%s%s is past its due date.',cur,private.money(v)),'/debts?status=overdue',v); end if;
  end if;
  if coalesce((pr->>'low_stock')::boolean,true) then
    select count(*) into n from products where business_id=b and archived_at is null and not is_service
      and ((low_stock_threshold>0 and stock_qty<=low_stock_threshold) or stock_qty<0);
    if n>0 then keys:=keys||'low_stock'::text; perform private.put_alert(b,'low_stock','low_stock','warning',
      format('%s %s running low',n,case when n=1 then 'product is' else 'products are' end),left((select string_agg(name,', ' order by stock_qty) from products where business_id=b and archived_at is null
        and not is_service and ((low_stock_threshold>0 and stock_qty<=low_stock_threshold) or stock_qty<0)),200),'/inventory?filter=low',n); end if;
  end if;
  -- Last 7 days against the weekly average of the 4 weeks before, once there are 4 full weeks of history.
  if coalesce((pr->>'sales_drop')::boolean,true) then
    select coalesce(sum(total-tax) filter (where sale_date>today-7),0), coalesce(sum(total-tax) filter (where sale_date<=today-7),0)/4 into v,w
      from sales where business_id=b and not voided and not is_opening and sale_date>today-35 and sale_date<=today;
    if w>0 and v<0.7*w and exists(select 1 from sales where business_id=b and not voided and not is_opening and sale_date<=today-34) then
      keys:=keys||'sales_drop'::text; perform private.put_alert(b,'sales_drop','sales_drop','warning','Sales are below your recent average',
      format('%s%s in the last 7 days, against a weekly average of %s%s over the 4 weeks before.',cur,private.money(v),cur,private.money(w)),'/reports',round(100-100*v/w)); end if;
  end if;
  -- A category this month at 1.5 times its average over the previous 3 months.
  if coalesce((pr->>'expense_spike')::boolean,true) then
    for r in select category, sum(amount) filter (where expense_date>=m0) a, sum(amount) filter (where expense_date<m0)/3 avg3 from expenses
      where business_id=b and not voided and expense_date>=m0-interval '3 months' and expense_date<=today group by 1 loop
      if r.avg3>0 and r.a>=1.5*r.avg3 and exists(select 1 from expenses where business_id=b and not voided and expense_date<m0-interval '2 months') then
        keys:=keys||('expense:'||r.category||':'||m0); perform private.put_alert(b,'expense_spike','expense:'||r.category||':'||m0,'warning',r.category||' spending is unusually high',
        format('%s%s so far this month, against a monthly average of %s%s.',cur,private.money(r.a),cur,private.money(r.avg3)),'/reports',r.a); end if;
    end loop;
  end if;
  if coalesce((pr->>'inactive_customers')::boolean,true) then
    select count(*) into n from (select customer_id from sales where business_id=b and not voided and not is_opening and customer_id is not null
      group by 1 having count(*)>=2 and max(sale_date)<today-60) z;
    if n>0 then keys:=keys||'inactive'::text; perform private.put_alert(b,'inactive_customers','inactive','info',
      format('%s repeat %s not bought in 60 days',n,case when n=1 then 'customer has' else 'customers have' end),'A short message may bring them back.','/follow-ups',n); end if;
  end if;
  if coalesce((pr->>'monthly_report')::boolean,true) and extract(day from today)<=7 and exists
    (select 1 from transactions where business_id=b and status='posted' and txn_date>=m0-interval '1 month' and txn_date<m0) then
    keys:=keys||('report:'||m0); perform private.put_alert(b,'monthly_report','report:'||m0,'info',
      trim(to_char(m0-interval '1 month','Month'))||' report is ready','See how the month went, or download it for Excel.','/reports?period=last_month',0);
  end if;
  update notifications set resolved_at=now() where business_id=b and resolved_at is null and not dedupe_key=any(keys) and rule<>'system';
  return (select count(*) from notifications where business_id=b and resolved_at is null and read_at is null);
end $$;

-- ---------------------------------------------------------------- plan limits and rate limits
create function private.current_plan(b uuid) returns plans language sql stable security definer set search_path = public, pg_temp as $$
  select p.* from plans p where p.code = coalesce((select s.plan_code from subscriptions s where s.business_id=b and s.status in ('active','past_due','cancelled')
    and (s.plan_code='free' or s.current_period_end > now())),'free') $$;

create function public.get_usage(b uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare pl plans;
begin
  perform private.require_member(b); pl := private.current_plan(b);
  return jsonb_build_object('plan',pl.code,'plan_name',pl.name,'limits',pl.limits,'used',coalesce((select jsonb_object_agg(metric,used) from usage_counters
    where business_id=b and period=date_trunc('month',private.business_today(b))::date),'{}'));
end $$;

create function public.consume_usage(b uuid, m text) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare pl plans; lim int; u int; per date;
begin
  perform private.require_member(b);
  if m not in ('scans','questions') then perform private.fail('Unknown usage type.'); end if;
  pl := private.current_plan(b); lim := (pl.limits->>m)::int; per := date_trunc('month',private.business_today(b))::date;
  insert into usage_counters (business_id,metric,period,used) values (b,m,per,1)
  on conflict (business_id,metric,period) do update set used=usage_counters.used+1 returning used into u;
  if lim is not null and u>lim then
    perform private.fail(format('You have used all %s %s on the %s plan this month.',lim,m,pl.name),'LIMIT'); end if;
  return jsonb_build_object('used',u,'limit',lim);
end $$;

-- Keyed by user, so a caller can only ever slow themselves down.
create function public.hit_rate_limit(action text, max_hits int, window_seconds int) returns boolean
language plpgsql security definer set search_path = public, private, pg_temp as $$
declare h int; k text := coalesce(auth.uid()::text,'anon') || ':' || left(action,60);
begin
  insert into private.rate_limits as r (key,window_start,hits) values (k,now(),1)
  on conflict (key) do update set hits=case when r.window_start<now()-make_interval(secs=>window_seconds) then 1 else r.hits+1 end,
    window_start=case when r.window_start<now()-make_interval(secs=>window_seconds) then now() else r.window_start end returning hits into h;
  return h<=max_hits;
end $$;

create function public.log_system_error(area text, message text, detail text default null) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into system_errors (user_id,area,message,detail) select auth.uid(),left($1,80),left($2,500),left($3,2000) where auth.uid() is not null $$;

-- ---------------------------------------------------------------- platform administration
-- Administrators see accounts and usage. None of these return a business's sales, customers or balances.
create function private.require_admin() returns void language plpgsql stable as $$
begin if not private.is_admin() then perform private.fail('This area is for BizMind administrators.','FORBIDDEN'); end if; end $$;

create function public.admin_overview() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'users',(select count(*) from profiles),'users_30d',(select count(*) from profiles where created_at>now()-interval '30 days'),
    'businesses',(select count(*) from businesses),
    'active_7d',(select count(distinct business_id) from transactions where created_at>now()-interval '7 days'),
    'transactions_30d',(select count(*) from transactions where created_at>now()-interval '30 days'),
    'revenue_kobo_30d',(select coalesce(sum(amount_kobo),0) from subscription_payments where status='success' and paid_at>now()-interval '30 days'),
    'revenue_kobo_all',(select coalesce(sum(amount_kobo),0) from subscription_payments where status='success'),
    'plans',(select coalesce(jsonb_agg(x),'[]') from (select p.name, count(s.id)::int count from plans p left join subscriptions s on s.plan_code=p.code and s.status<>'expired' group by p.code,p.name,p.sort order by p.sort) x),
    'ai_30d',(select jsonb_build_object('calls',count(*),'failed',count(*) filter (where not ok),'input_tokens',coalesce(sum(input_tokens),0),'output_tokens',coalesce(sum(output_tokens),0))
      from ai_interactions where created_at>now()-interval '30 days'),
    'scans_30d',(select jsonb_build_object('documents',count(*),'failed',count(*) filter (where status='failed')) from uploaded_documents where created_at>now()-interval '30 days'),
    'extractions_30d',(select jsonb_build_object('found',count(*),'confirmed',count(*) filter (where status='confirmed'),'rejected',count(*) filter (where status='rejected')) from document_extractions where created_at>now()-interval '30 days'),
    'open_tickets',(select count(*) from support_tickets where status='open'),
    'errors_24h',(select count(*) from system_errors where created_at>now()-interval '24 hours'),
    'daily',(select jsonb_agg(jsonb_build_object('date',d::date,'signups',(select count(*) from profiles where created_at::date=d::date),
      'records',(select count(*) from transactions where created_at::date=d::date)) order by d) from generate_series(current_date-29,current_date,'1 day') d));
end $$;

create function public.admin_list(what text, q text default null, lim int default 50, off int default 0) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare term text := '%'||coalesce(q,'')||'%'; o jsonb;
begin
  perform private.require_admin(); lim := least(greatest(lim,1),200);
  if what='users' then select jsonb_agg(x) into o from (select p.id,p.full_name,p.email,p.phone,p.created_at,p.suspended_at,
      (select count(*) from business_members m where m.user_id=p.id) businesses, exists(select 1 from platform_admins a where a.user_id=p.id) is_admin
      from profiles p where p.full_name ilike term or p.email ilike term or p.phone ilike term order by p.created_at desc limit lim offset off) x;
  elsif what='businesses' then select jsonb_agg(x) into o from (select b.id,b.name,b.category,b.location,b.created_at,p.email owner_email,s.plan_code,s.status subscription_status,s.current_period_end,
      (select count(*) from transactions t where t.business_id=b.id) records,(select max(created_at) from transactions t where t.business_id=b.id) last_activity,
      (select coalesce(sum(used),0) from usage_counters u where u.business_id=b.id and u.metric='scans' and u.period=date_trunc('month',now())::date) scans_this_month,
      (select coalesce(sum(used),0) from usage_counters u where u.business_id=b.id and u.metric='questions' and u.period=date_trunc('month',now())::date) questions_this_month
      from businesses b join profiles p on p.id=b.owner_id left join subscriptions s on s.business_id=b.id
      where b.name ilike term or p.email ilike term order by b.created_at desc limit lim offset off) x;
  elsif what='tickets' then select jsonb_agg(x) into o from (select k.*,p.email,p.full_name,b.name business from support_tickets k join profiles p on p.id=k.user_id left join businesses b on b.id=k.business_id
      where k.subject ilike term or p.email ilike term order by (k.status='open') desc,k.created_at desc limit lim offset off) x;
  elsif what='errors' then select jsonb_agg(x) into o from (select * from system_errors where message ilike term or area ilike term order by created_at desc limit lim offset off) x;
  elsif what='payments' then select jsonb_agg(x) into o from (select y.*,b.name business from subscription_payments y left join businesses b on b.id=y.business_id order by y.created_at desc limit lim offset off) x;
  elsif what='plans' then select jsonb_agg(x) into o from (select * from plans order by sort) x;
  elsif what='settings' then select jsonb_agg(x) into o from (select * from app_settings order by key) x;
  elsif what='audit' then select jsonb_agg(x) into o from (select a.*,p.email from audit_logs a left join profiles p on p.id=a.user_id where a.business_id is null order by a.created_at desc limit lim) x;
  else perform private.fail('Unknown list.'); end if;
  return coalesce(o,'[]');
end $$;

create function public.admin_action(act text, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare tgt uuid := (private.txt(p,'id'))::uuid; bef jsonb;
begin
  perform private.require_admin();
  if act='suspend_user' or act='restore_user' then
    if tgt=auth.uid() then perform private.fail('You cannot suspend your own account.'); end if;
    update profiles set suspended_at=case when act='suspend_user' then now() end, updated_at=now() where id=tgt;
  elsif act='reply_ticket' then
    if private.txt(p,'reply') is null then perform private.fail('Write a reply first.'); end if;
    update support_tickets set reply=private.txt(p,'reply'),replied_at=now(),status='answered' where id=tgt;
  elsif act='close_ticket' then update support_tickets set status='closed' where id=tgt;
  elsif act='save_plan' then
    select to_jsonb(x) into bef from plans x where code=p->>'code';
    if bef is null then perform private.fail('That plan was not found.'); end if;
    update plans set name=coalesce(private.txt(p,'name'),name),description=coalesce(p->>'description',description),price_kobo=coalesce(private.num(p,'price_kobo'),price_kobo)::int,
      paystack_plan_code=private.txt(p,'paystack_plan_code'),limits=coalesce(p->'limits',limits),active=coalesce((p->>'active')::boolean,active),updated_at=now() where code=p->>'code';
  elsif act='save_setting' then
    if p->>'key' not in ('ai_provider','signups_open') then perform private.fail('Unknown setting.'); end if;
    insert into app_settings (key,value) values (p->>'key',p->'value') on conflict (key) do update set value=excluded.value,updated_at=now();
  else perform private.fail('Unknown action.'); end if;
  perform private.audit(null,act,'platform',tgt,bef,p);
end $$;

-- ---------------------------------------------------------------- Paystack
-- Called only by the webhook, after the signature has been verified. Safe to replay.
create function public.apply_paystack_event(event_id text, event text, d jsonb) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare bid uuid; pl plans; s subscriptions; amt int; ends timestamptz;
begin
  insert into webhook_events (id,event,payload) values (event_id,event,d) on conflict do nothing;
  if not found then return 'duplicate'; end if;
  begin bid := (d->'metadata'->>'business_id')::uuid; exception when others then bid := null; end;
  select * into s from subscriptions where paystack_subscription_code = coalesce(d->>'subscription_code', d->'subscription'->>'subscription_code') for update;
  if s.id is null and bid is not null then select * into s from subscriptions where business_id=bid for update; end if;
  if s.id is null and d->'customer'->>'customer_code' is not null then
    select * into s from subscriptions where paystack_customer_code=d->'customer'->>'customer_code' order by updated_at desc limit 1 for update; end if;
  bid := s.business_id;
  -- Paystack may announce a subscription before its first charge, when the customer is not known yet. Forget the event so the retry can match it.
  if bid is null and event='subscription.create' then delete from webhook_events where id=event_id; return 'retry'; end if;
  if bid is null then return 'unmatched'; end if;
  select * into pl from plans where paystack_plan_code=coalesce(d->'plan'->>'plan_code',d->>'plan') and paystack_plan_code is not null;
  if pl.code is null then select * into pl from plans where code=d->'metadata'->>'plan_code'; end if;
  if pl.code is null and s.plan_code<>'free' then select * into pl from plans where code=s.plan_code; end if;
  amt := coalesce((d->>'amount')::int,0);

  if event='charge.success' then
    if pl.code is null or pl.code='free' then return 'unmatched'; end if;
    if amt < pl.price_kobo or coalesce(d->>'currency','NGN')<>'NGN' then return 'amount_mismatch'; end if;
    insert into subscription_payments (business_id,reference,plan_code,amount_kobo,status,paid_at)
    values (bid,d->>'reference',pl.code,amt,'success',coalesce((d->>'paid_at')::timestamptz,now())) on conflict (reference) do nothing;
    if not found then return 'duplicate'; end if;
    ends := greatest(coalesce(case when s.plan_code=pl.code then s.current_period_end end,now()),now()) + interval '1 month';
    update subscriptions set plan_code=pl.code,status='active',current_period_start=now(),current_period_end=ends,cancel_at_period_end=false,
      paystack_customer_code=coalesce(d->'customer'->>'customer_code',paystack_customer_code),updated_at=now() where id=s.id;
  elsif event='subscription.create' then
    update subscriptions set paystack_subscription_code=d->>'subscription_code',paystack_email_token=d->>'email_token',
      paystack_customer_code=coalesce(d->'customer'->>'customer_code',paystack_customer_code),updated_at=now() where id=s.id;
  elsif event='invoice.payment_failed' then
    update subscriptions set status='past_due',updated_at=now() where id=s.id;
    perform private.put_alert(bid,'system','payment_failed:'||event_id,'critical','Your BizMind payment did not go through','Update your card to keep your plan. You can still record and export everything.','/billing',1);
  elsif event in ('subscription.disable','subscription.not_renew') then
    update subscriptions set status='cancelled',cancel_at_period_end=true,updated_at=now() where id=s.id;
  else return 'ignored'; end if;
  perform private.audit(bid,event,'subscription',s.id,jsonb_build_object('plan',s.plan_code,'status',s.status),jsonb_build_object('plan',pl.code));
  return 'applied';
end $$;

-- ---------------------------------------------------------------- list and detail views
create view public.product_list with (security_invoker = true) as
select p.*, c.name as category, s.name as supplier,
  not p.is_service and ((p.low_stock_threshold > 0 and p.stock_qty <= p.low_stock_threshold) or p.stock_qty < 0) as is_low,
  case when p.is_service then null else round(greatest(p.stock_qty,0) * p.avg_cost, 2) end as stock_value
from products p left join product_categories c on c.id = p.category_id left join suppliers s on s.id = p.supplier_id;

create view public.invoice_list with (security_invoker = true) as
select i.*, coalesce(s.amount_paid,0) as amount_paid, coalesce(s.credited,0) as credited, coalesce(s.outstanding,i.total) as outstanding, s.transaction_id,
  case when i.status <> 'issued' then i.status when s.outstanding = 0 then 'paid'
    when i.due_date < (now() at time zone b.timezone)::date then 'overdue' when s.amount_paid > 0 or s.credited > 0 then 'partial' else 'unpaid' end as payment_status
from invoices i left join sales s on s.id = i.sale_id join businesses b on b.id = i.business_id;

create function public.get_transaction(b uuid, txn uuid) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
begin
  perform private.require_member(b);
  return (select to_jsonb(t) || jsonb_build_object('customer',c.name,'customer_phone',c.phone,'supplier',sp.name,
    'sale',to_jsonb(s),'purchase',to_jsonb(pu),'expense',to_jsonb(e),'refund',to_jsonb(r),
    'invoice',(select jsonb_build_object('id',i.id,'number',i.number) from invoices i where i.sale_id=s.id and i.status='issued'),
    'document',case when t.source in ('scan','note') then t.source_id end,
    'corrected_by',(select jsonb_build_object('id',x.id,'txn_no',x.txn_no) from transactions x where x.corrects_id=t.id and x.business_id=b limit 1),
    'corrects',(select jsonb_build_object('id',x.id,'txn_no',x.txn_no) from transactions x where x.id=t.corrects_id and x.business_id=b),
    'items',coalesce((select jsonb_agg(to_jsonb(i) order by i.position) from sale_items i where i.sale_id=s.id),
      (select jsonb_agg(to_jsonb(i)||jsonb_build_object('description',p.name)) from purchase_items i join products p on p.id=i.product_id where i.purchase_id=pu.id),'[]'),
    'payments',(select coalesce(jsonb_agg(jsonb_build_object('id',y.id,'amount',y.amount,'direction',y.direction,'method',y.method,'paid_on',y.paid_on,'voided',y.voided,'transaction_id',y.transaction_id,'txn_no',x.txn_no,'purpose',y.purpose) order by y.paid_on,y.created_at),'[]')
      from payments y join transactions x on x.id=y.transaction_id where y.transaction_id=t.id or y.sale_id=s.id or y.purchase_id=pu.id),
    'movements',(select coalesce(jsonb_agg(jsonb_build_object('product',p.name,'product_id',p.id,'qty',m.qty_delta,'kind',m.kind,'after',m.qty_after) order by m.seq),'[]') from inventory_movements m join products p on p.id=m.product_id where m.transaction_id=t.id),
    'audit',(select coalesce(jsonb_agg(jsonb_build_object('action',a.action,'reason',a.reason,'at',a.created_at) order by a.created_at),'[]') from audit_logs a where a.entity_id=t.id and a.business_id=b))
  from transactions t left join customers c on c.id=t.customer_id left join suppliers sp on sp.id=t.supplier_id left join sales s on s.transaction_id=t.id
    left join purchases pu on pu.transaction_id=t.id left join expenses e on e.transaction_id=t.id left join refunds r on r.transaction_id=t.id
  where t.id=txn and t.business_id=b);
end $$;
