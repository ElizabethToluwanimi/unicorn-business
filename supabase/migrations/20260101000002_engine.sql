-- The posting engine. Every financial change goes through these functions, each of which
-- runs in one database transaction. Clients have no direct write access to financial tables.
--
-- Costing method: perpetual weighted average. Stock in at a known cost re-averages the
-- product; stock out leaves at the current average, which is frozen on the sale line.

-- ---------------------------------------------------------------- helpers
create function private.fail(msg text, code text default 'INVALID') returns void
language plpgsql as $$ begin raise exception '%', msg using errcode = 'P0001', hint = code; end $$;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as
$$ select exists (select 1 from platform_admins where user_id = auth.uid()) $$;

-- Businesses the signed-in user may touch. Suspended users get none.
create function private.my_businesses() returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select m.business_id from business_members m join profiles p on p.id = m.user_id
  where m.user_id = auth.uid() and p.suspended_at is null $$;

create function private.my_role(b uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select m.role from business_members m join profiles p on p.id = m.user_id
  where m.user_id = auth.uid() and m.business_id = b and p.suspended_at is null $$;

create function private.require_member(b uuid, roles text[] default '{owner,manager,staff}') returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r text := private.my_role(b);
begin
  if r is null then perform private.fail('You do not have access to this business.', 'FORBIDDEN'); end if;
  if not r = any(roles) then perform private.fail('Only the owner or a manager can do this.', 'FORBIDDEN'); end if;
end $$;

create function private.business_today(b uuid) returns date
language sql stable security definer set search_path = public, pg_temp as
$$ select (now() at time zone timezone)::date from businesses where id = b $$;

create function private.audit(b uuid, act text, ent text, eid uuid, bef jsonb, aft jsonb, why text default null)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into audit_logs (business_id, user_id, action, entity, entity_id, before, after, reason)
  values (b, auth.uid(), act, ent, eid, bef, aft, why) $$;

-- Collision-safe: the counter row is locked by the upsert until the transaction ends.
create function private.next_number(b uuid, k text, prefix text, y int, width int) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  insert into document_counters (business_id, kind, year, last_no) values (b, k, y, 1)
  on conflict (business_id, kind, year) do update set last_no = document_counters.last_no + 1
  returning last_no into n;
  return prefix || '-' || y || '-' || case when length(n::text) >= width then n::text else lpad(n::text, width, '0') end;
end $$;

create function private.num(p jsonb, k text, dflt numeric default null) returns numeric
language plpgsql immutable as $$
begin
  if p->>k is null or trim(p->>k) = '' then return dflt; end if;
  if (p->>k) !~ '^\s*-?\d+(\.\d+)?\s*$' then perform private.fail(format('"%s" is not a valid number.', p->>k)); end if;
  return (p->>k)::numeric;
end $$;

create function private.txt(p jsonb, k text) returns text language sql immutable as
$$ select nullif(trim(p->>k), '') $$;

create function private.money(v numeric) returns text language sql immutable as
$$ select regexp_replace(to_char(v, 'FM999,999,999,990.00'), '\.00$', '') $$;

create function private.check_date(b uuid, d date) returns date
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  d := coalesce(d, private.business_today(b));
  if d > private.business_today(b) then perform private.fail('The date cannot be in the future.'); end if;
  if d < date '2000-01-01' then perform private.fail('That date is too far in the past.'); end if;
  return d;
end $$;

create function private.resolve_customer(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare cid uuid := (private.txt(p,'customer_id'))::uuid; nm text := private.txt(p,'customer_name');
begin
  if cid is not null then
    perform 1 from customers where id = cid and business_id = b;
    if not found then perform private.fail('That customer was not found.'); end if;
    return cid;
  end if;
  if nm is null then return null; end if;
  select id into cid from customers where business_id = b and lower(name) = lower(nm) and archived_at is null
    order by created_at limit 1;
  if cid is null then
    insert into customers (business_id, name, phone) values (b, nm, private.txt(p,'customer_phone')) returning id into cid;
  end if;
  return cid;
end $$;

create function private.resolve_supplier(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare sid uuid := (private.txt(p,'supplier_id'))::uuid; nm text := private.txt(p,'supplier_name');
begin
  if sid is not null then
    perform 1 from suppliers where id = sid and business_id = b;
    if not found then perform private.fail('That supplier was not found.'); end if;
    return sid;
  end if;
  if nm is null then return null; end if;
  select id into sid from suppliers where business_id = b and lower(name) = lower(nm) and archived_at is null
    order by created_at limit 1;
  if sid is null then insert into suppliers (business_id, name) values (b, nm) returning id into sid; end if;
  return sid;
end $$;

create function private.new_txn(b uuid, t text, d date, amt numeric, descr text, p jsonb,
  cust uuid default null, supp uuid default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare tid uuid;
begin
  insert into transactions (business_id, txn_no, type, txn_date, amount, description, notes, customer_id, supplier_id,
    source, source_id, idempotency_key, corrects_id, created_by)
  values (b, private.next_number(b,'txn','TX',extract(year from d)::int,5), t, d, amt, left(coalesce(descr,''),500),
    private.txt(p,'notes'), cust, supp, coalesce(private.txt(p,'source'),'manual'), (private.txt(p,'source_id'))::uuid,
    (private.txt(p,'idempotency_key'))::uuid, (private.txt(p,'corrects_id'))::uuid, auth.uid())
  returning id into tid;
  perform private.audit(b, 'create', t, tid, null, p - 'idempotency_key');
  return tid;
end $$;

-- A repeated submit (double tap, retry after a dropped connection) returns the first result.
create function private.replayed(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare k uuid := (private.txt(p,'idempotency_key'))::uuid; tid uuid;
begin
  if k is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(b::text || k::text, 0));
  select id into tid from transactions where business_id = b and idempotency_key = k;
  return tid;
end $$;

-- ---------------------------------------------------------------- stock ledger
create function private.move_stock(b uuid, pid uuid, tid uuid, k text, delta numeric, cost numeric,
  d date, allow_negative boolean default false, why text default null, rev uuid default null) returns numeric
language plpgsql security definer set search_path = public, pg_temp as $$
declare pr products; newq numeric; newavg numeric; used numeric;
begin
  select * into pr from products where id = pid and business_id = b for update;
  if not found then perform private.fail('That product was not found.'); end if;
  if pr.is_service then return 0; end if;
  newq := pr.stock_qty + delta;
  newavg := pr.avg_cost;
  if delta > 0 then
    used := coalesce(cost, pr.avg_cost);
    if cost is not null then
      if pr.avg_cost is null or pr.stock_qty <= 0 then newavg := cost;
      else newavg := round((pr.stock_qty * pr.avg_cost + delta * cost) / newq, 4); end if;
    end if;
  else
    if newq < 0 and not allow_negative then
      perform private.fail(format('Only %s of %s in stock.', trim_scale(greatest(pr.stock_qty,0)), pr.name), 'INSUFFICIENT_STOCK');
    end if;
    used := coalesce(cost, pr.avg_cost);
    -- Taking stock back out at its own cost (undoing a purchase) restores the earlier average.
    if rev is not null and cost is not null and pr.avg_cost is not null and newq > 0 then
      newavg := greatest(round((pr.stock_qty * pr.avg_cost + delta * cost) / newq, 4), 0);
    end if;
  end if;
  update products set stock_qty = newq, avg_cost = newavg, updated_at = now() where id = pid;
  insert into inventory_movements (business_id, product_id, transaction_id, kind, reverses_id, qty_delta, unit_cost,
    qty_after, avg_cost_after, reason, moved_on, created_by)
  values (b, pid, tid, k, rev, delta, used, newq, newavg, why, d, auth.uid());
  return used;
end $$;

-- A reversal carries the business date of the movement it undoes, so past-period stock reports agree with sales reports.
create function private.reverse_movements(b uuid, tid uuid, allow_negative boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m inventory_movements;
begin
  for m in select * from inventory_movements where transaction_id = tid and business_id = b and kind <> 'reversal'
    order by product_id, seq desc loop
    perform private.move_stock(b, m.product_id, tid, 'reversal', -m.qty_delta, m.unit_cost, m.moved_on, allow_negative, 'Record voided', m.id);
  end loop;
end $$;

-- ---------------------------------------------------------------- sales
create function private.post_sale(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  d date := private.check_date(b, (private.txt(p,'date'))::date);
  due date := (private.txt(p,'due_date'))::date;
  items jsonb := coalesce(p->'items','[]'); n int := jsonb_array_length(items);
  disc numeric := round(private.num(p,'discount',0),2); chg numeric := round(private.num(p,'charges',0),2);
  tax_total numeric := round(private.num(p,'tax',0),2); sub numeric := 0; tot numeric; paid numeric;
  cust uuid; tid uuid; sid uuid; i int; it jsonb; q numeric; up numeric; lt numeric; given numeric; net numeric; tx numeric;
  lts numeric[] := '{}'; run numeric := 0; run_net numeric := 0; run_tax numeric := 0; prev_net numeric; prev_tax numeric;
  pr products; cost numeric; adj boolean := coalesce((p->>'adjust_stock')::boolean, true);
  neg boolean := coalesce((p->>'allow_negative')::boolean, false); summary text := ''; descr text; item_id uuid;
begin
  tid := private.replayed(b,p); if tid is not null then return tid; end if;
  if n = 0 then perform private.fail('Add at least one item to this sale.'); end if;
  if n > 200 then perform private.fail('A sale can have at most 200 items.'); end if;
  if disc < 0 or chg < 0 or tax_total < 0 then perform private.fail('Discount, charges and tax cannot be negative.'); end if;
  for i in 0..n-1 loop
    it := items->i; q := private.num(it,'quantity'); up := round(private.num(it,'unit_price'),2);
    if q is null or q <= 0 then perform private.fail(format('Enter a quantity above zero for item %s.', i+1)); end if;
    if up is null or up < 0 then perform private.fail(format('Enter a price for item %s.', i+1)); end if;
    lt := round(q * up, 2);
    -- "3 for 10,000" has no exact unit price: keep the written total when it only differs by rounding.
    given := round(private.num(it,'line_total'),2);
    if given is not null and abs(given - lt) <= 0.01 * greatest(q,1) then lt := given; end if;
    lts := lts || lt; sub := sub + lt;
  end loop;
  if disc > sub then perform private.fail('The discount is more than the sale.'); end if;
  tot := sub - disc + chg + tax_total;
  paid := round(private.num(p,'amount_paid',0),2);
  if paid < 0 then perform private.fail('Amount paid cannot be negative.'); end if;
  if paid > tot then perform private.fail(format('Amount paid (%s) is more than the total (%s).', private.money(paid), private.money(tot))); end if;
  cust := private.resolve_customer(b,p);
  if paid < tot and cust is null then
    perform private.fail('Choose a customer so you know who owes the balance.', 'CUSTOMER_REQUIRED');
  end if;
  if due is not null and due < d then perform private.fail('The due date is before the sale date.'); end if;

  tid := private.new_txn(b, case when paid < tot then 'credit_sale' else 'sale' end, d, tot, '', p, cust);
  insert into sales (business_id, transaction_id, customer_id, sale_date, due_date, subtotal, discount, charges, tax, total, amount_paid)
  values (b, tid, cust, d, case when paid < tot then due end, sub, disc, chg, tax_total, tot, paid) returning id into sid;

  -- Lock products in a fixed order so two sales cannot deadlock.
  perform 1 from products where business_id = b and id in
    (select (private.txt(x,'product_id'))::uuid from jsonb_array_elements(items) x) order by id for update;

  for i in 0..n-1 loop
    it := items->i; q := private.num(it,'quantity'); up := round(private.num(it,'unit_price'),2); lt := lts[i+1];
    pr := null; cost := null;
    if private.txt(it,'product_id') is not null then
      select * into pr from products where id = (private.txt(it,'product_id'))::uuid and business_id = b;
      if not found then perform private.fail(format('The product for item %s was not found.', i+1)); end if;
    elsif private.txt(it,'description') is not null then
      select * into pr from products where business_id = b and archived_at is null
        and lower(name) = lower(private.txt(it,'description')) order by created_at limit 1;
    end if;
    descr := coalesce(private.txt(it,'description'), pr.name);
    if descr is null then perform private.fail(format('Choose a product or describe item %s.', i+1)); end if;
    -- Cumulative rounding: item shares always add up exactly to the sale discount and tax.
    prev_net := run_net; prev_tax := run_tax; run := run + lt;
    run_net := case when sub = 0 then 0 else round((sub - disc) * run / sub, 2) end;
    run_tax := case when sub = 0 then 0 else round(tax_total * run / sub, 2) end;
    net := run_net - prev_net; tx := run_tax - prev_tax;
    if pr.id is not null then
      if pr.is_service then cost := coalesce(pr.avg_cost, 0);
      elsif adj then cost := private.move_stock(b, pr.id, tid, 'sale', -q, null, d, neg);
      else cost := pr.avg_cost; end if;
    end if;
    insert into sale_items (business_id, sale_id, product_id, position, description, quantity, unit_price, line_total, net_amount, tax_amount, unit_cost)
    values (b, sid, pr.id, i+1, left(descr,300), q, up, lt, net, tx, cost) returning id into item_id;
    if i < 3 then summary := summary || case when i > 0 then ', ' else '' end || trim_scale(q) || ' ' || descr; end if;
  end loop;
  if n > 3 then summary := summary || format(' and %s more', n-3); end if;
  update transactions set description = left(summary,500) where id = tid;

  if paid > 0 then
    insert into payments (business_id, transaction_id, direction, purpose, sale_id, customer_id, amount, method, paid_on)
    values (b, tid, 'in', 'sale', sid, cust, paid, coalesce(private.txt(p,'payment_method'),'Cash'), d);
  end if;
  return tid;
end $$;

-- A debt that existed before the business joined BizMind. It is owed, but it is not new revenue.
create function private.post_opening_balance(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare d date := private.check_date(b,(private.txt(p,'date'))::date); amt numeric := round(private.num(p,'amount'),2);
  cust uuid; tid uuid; due date := (private.txt(p,'due_date'))::date;
begin
  tid := private.replayed(b,p); if tid is not null then return tid; end if;
  if amt is null or amt <= 0 then perform private.fail('Enter how much the customer owes.'); end if;
  cust := private.resolve_customer(b,p);
  if cust is null then perform private.fail('Choose the customer who owes this money.', 'CUSTOMER_REQUIRED'); end if;
  if due < d then perform private.fail('The due date is before the date of the debt.'); end if;
  tid := private.new_txn(b,'opening_balance',d,amt,coalesce(private.txt(p,'description'),'Old balance brought forward'),p,cust);
  insert into sales (business_id, transaction_id, customer_id, sale_date, due_date, is_opening, subtotal, total)
  values (b, tid, cust, d, due, true, amt, amt);
  return tid;
end $$;

-- ---------------------------------------------------------------- money in and out
create function private.post_expense(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare d date := private.check_date(b,(private.txt(p,'date'))::date); amt numeric := round(private.num(p,'amount'),2);
  cat text := coalesce(private.txt(p,'category'),'Other'); tid uuid;
begin
  tid := private.replayed(b,p); if tid is not null then return tid; end if;
  if amt is null or amt <= 0 then perform private.fail('Enter an amount above zero.'); end if;
  if cat not in ('Transport','Rent','Electricity','Staff','Advertising','Delivery','Supplies','Internet','Maintenance','Other') then
    perform private.fail('Choose an expense category from the list.'); end if;
  tid := private.new_txn(b,'expense',d,amt,coalesce(private.txt(p,'description'),cat),p);
  insert into expenses (business_id, transaction_id, expense_date, category, description, amount, receipt_document_id)
  values (b, tid, d, cat, private.txt(p,'description'), amt, (private.txt(p,'receipt_document_id'))::uuid);
  insert into payments (business_id, transaction_id, direction, purpose, amount, method, paid_on)
  values (b, tid, 'out', 'expense', amt, coalesce(private.txt(p,'payment_method'),'Cash'), d);
  return tid;
end $$;

create function private.post_other_income(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare d date := private.check_date(b,(private.txt(p,'date'))::date); amt numeric := round(private.num(p,'amount'),2); tid uuid;
begin
  tid := private.replayed(b,p); if tid is not null then return tid; end if;
  if amt is null or amt <= 0 then perform private.fail('Enter an amount above zero.'); end if;
  tid := private.new_txn(b,'other_income',d,amt,coalesce(private.txt(p,'description'),'Other income'),p);
  insert into payments (business_id, transaction_id, direction, purpose, amount, method, paid_on)
  values (b, tid, 'in', 'other_income', amt, coalesce(private.txt(p,'payment_method'),'Cash'), d);
  return tid;
end $$;

-- Settles one chosen sale, or the customer's oldest debts first. Never creates revenue.
create function private.post_customer_payment(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare d date := private.check_date(b,(private.txt(p,'date'))::date); amt numeric := round(private.num(p,'amount'),2);
  cust uuid; tid uuid; sid uuid := (private.txt(p,'sale_id'))::uuid; s sales; left_amt numeric; part numeric; owed numeric; nm text;
begin
  tid := private.replayed(b,p); if tid is not null then return tid; end if;
  if amt is null or amt <= 0 then perform private.fail('Enter an amount above zero.'); end if;
  if sid is not null then select customer_id into cust from sales where id = sid and business_id = b;
  elsif private.txt(p,'customer_id') is not null then cust := private.resolve_customer(b,p);
  else select id into cust from customers where business_id = b and archived_at is null
         and lower(name) = lower(private.txt(p,'customer_name')) order by created_at limit 1; end if;
  if cust is null then perform private.fail('Choose the customer who paid.', 'CUSTOMER_REQUIRED'); end if;
  select name into nm from customers where id = cust;
  perform 1 from sales where business_id = b and customer_id = cust and not voided order by id for update;
  select coalesce(sum(outstanding),0) into owed from sales
    where business_id = b and customer_id = cust and not voided and (sid is null or id = sid);
  if owed = 0 then perform private.fail(format('%s has no outstanding balance. If this was for new goods, record a sale.', nm), 'NO_DEBT'); end if;
  if amt > owed then perform private.fail(format('%s owes %s. The payment cannot be more than that.', nm, private.money(owed))); end if;
  tid := private.new_txn(b,'customer_payment',d,amt,'Payment from '||nm,p,cust);
  left_amt := amt;
  for s in select * from sales where business_id = b and customer_id = cust and not voided and outstanding > 0
      and (sid is null or id = sid) order by coalesce(due_date, sale_date), sale_date, created_at loop
    exit when left_amt <= 0;
    part := least(left_amt, s.outstanding);
    update sales set amount_paid = amount_paid + part, updated_at = now() where id = s.id;
    insert into payments (business_id, transaction_id, direction, purpose, sale_id, customer_id, amount, method, paid_on, note)
    values (b, tid, 'in', 'sale', s.id, cust, part, coalesce(private.txt(p,'payment_method'),'Cash'), d, private.txt(p,'notes'));
    left_amt := left_amt - part;
  end loop;
  return tid;
end $$;

-- ---------------------------------------------------------------- purchases
-- Buying stock swaps cash for inventory. It becomes a cost only when the goods are sold.
create function private.post_purchase(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare d date := private.check_date(b,(private.txt(p,'date'))::date); items jsonb := coalesce(p->'items','[]');
  n int := jsonb_array_length(items); tot numeric := 0; paid numeric; supp uuid; tid uuid; puid uuid; it jsonb; i int;
  q numeric; c numeric; lt numeric; given numeric; pid uuid; pr products; summary text := ''; nm text;
begin
  tid := private.replayed(b,p); if tid is not null then return tid; end if;
  if n = 0 then perform private.fail('Add at least one product you bought.'); end if;
  if n > 200 then perform private.fail('A purchase can have at most 200 items.'); end if;
  for i in 0..n-1 loop
    it := items->i; q := private.num(it,'quantity'); c := private.num(it,'unit_cost');
    if q is null or q <= 0 then perform private.fail(format('Enter a quantity above zero for item %s.', i+1)); end if;
    if c is null or c < 0 then perform private.fail(format('Enter what you paid for item %s.', i+1)); end if;
    given := round(private.num(it,'line_total'),2); lt := round(q*c,2);
    if given is not null and abs(given - lt) <= 0.01 * greatest(q,1) then lt := given; end if;
    tot := tot + lt;
  end loop;
  paid := round(private.num(p,'amount_paid',tot),2);
  if paid < 0 or paid > tot then perform private.fail(format('Amount paid must be between 0 and %s.', private.money(tot))); end if;
  supp := private.resolve_supplier(b,p);
  if paid < tot and supp is null then perform private.fail('Choose a supplier so you know who you owe.', 'SUPPLIER_REQUIRED'); end if;
  tid := private.new_txn(b,'stock_purchase',d,tot,'',p,null,supp);
  insert into purchases (business_id, transaction_id, supplier_id, purchase_date, total, amount_paid)
  values (b,tid,supp,d,tot,paid) returning id into puid;
  perform 1 from products where business_id = b and id in
    (select (private.txt(x,'product_id'))::uuid from jsonb_array_elements(items) x) order by id for update;
  for i in 0..n-1 loop
    it := items->i; q := private.num(it,'quantity'); c := private.num(it,'unit_cost'); pr := null;
    given := round(private.num(it,'line_total'),2); lt := round(q*c,2);
    if given is not null and abs(given - lt) <= 0.01 * greatest(q,1) then lt := given; end if;
    pid := (private.txt(it,'product_id'))::uuid; nm := private.txt(it,'description');
    if pid is not null then select * into pr from products where id = pid and business_id = b;
    elsif nm is not null then
      select * into pr from products where business_id = b and archived_at is null and lower(name) = lower(nm) order by created_at limit 1;
      if not found then
        insert into products (business_id, name, cost_price, supplier_id) values (b, left(nm,120), round(c,2), supp) returning * into pr;
      end if;
    end if;
    if pr.id is null then perform private.fail(format('Choose a product for item %s.', i+1)); end if;
    if pr.is_service then perform private.fail(format('%s is a service, so it cannot be bought into stock.', pr.name)); end if;
    insert into purchase_items (business_id, purchase_id, product_id, quantity, unit_cost, line_total) values (b,puid,pr.id,q,c,lt);
    perform private.move_stock(b, pr.id, tid, 'purchase', q, case when q > 0 then lt/q end, d);
    update products set cost_price = round(c,2) where id = pr.id;
    if i < 3 then summary := summary || case when i > 0 then ', ' else '' end || trim_scale(q) || ' ' || pr.name; end if;
  end loop;
  if n > 3 then summary := summary || format(' and %s more', n-3); end if;
  update transactions set description = left(summary,500) where id = tid;
  if paid > 0 then
    insert into payments (business_id, transaction_id, direction, purpose, purchase_id, supplier_id, amount, method, paid_on)
    values (b,tid,'out','purchase',puid,supp,paid,coalesce(private.txt(p,'payment_method'),'Cash'),d);
  end if;
  return tid;
end $$;

create function private.post_supplier_payment(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare d date := private.check_date(b,(private.txt(p,'date'))::date); amt numeric := round(private.num(p,'amount'),2);
  supp uuid := private.resolve_supplier(b, p - 'supplier_name'); tid uuid; owed numeric; left_amt numeric; part numeric; r purchases; nm text;
begin
  tid := private.replayed(b,p); if tid is not null then return tid; end if;
  if supp is null then perform private.fail('Choose a supplier.'); end if;
  if amt is null or amt <= 0 then perform private.fail('Enter an amount above zero.'); end if;
  select name into nm from suppliers where id = supp;
  perform 1 from purchases where business_id = b and supplier_id = supp and not voided order by id for update;
  select coalesce(sum(outstanding),0) into owed from purchases where business_id = b and supplier_id = supp and not voided;
  if amt > owed then perform private.fail(format('You owe %s %s. The payment cannot be more than that.', nm, private.money(owed))); end if;
  tid := private.new_txn(b,'supplier_payment',d,amt,'Payment to '||nm,p,null,supp); left_amt := amt;
  for r in select * from purchases where business_id = b and supplier_id = supp and not voided and outstanding > 0
      order by purchase_date, created_at loop
    exit when left_amt <= 0; part := least(left_amt, r.outstanding);
    update purchases set amount_paid = amount_paid + part where id = r.id;
    insert into payments (business_id, transaction_id, direction, purpose, purchase_id, supplier_id, amount, method, paid_on, note)
    values (b,tid,'out','purchase',r.id,supp,part,coalesce(private.txt(p,'payment_method'),'Cash'),d,private.txt(p,'notes'));
    left_amt := left_amt - part;
  end loop;
  return tid;
end $$;

-- ---------------------------------------------------------------- corrections
create function private.post_adjustment(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare d date := private.check_date(b,(private.txt(p,'date'))::date); pid uuid := (private.txt(p,'product_id'))::uuid;
  pr products; delta numeric; why text := private.txt(p,'reason'); tid uuid; cost numeric;
begin
  tid := private.replayed(b,p); if tid is not null then return tid; end if;
  if why is null then perform private.fail('Give a reason for changing the stock.'); end if;
  select * into pr from products where id = pid and business_id = b for update;
  if not found or pr.is_service then perform private.fail('Choose a product that you keep in stock.'); end if;
  delta := coalesce(private.num(p,'new_quantity') - pr.stock_qty, private.num(p,'change'));
  if delta is null or delta = 0 then perform private.fail('The stock level has not changed.'); end if;
  tid := private.new_txn(b,'stock_adjustment',d,0,format('%s: %s%s (%s)', pr.name, case when delta>0 then '+' else '' end, trim_scale(delta), why),p);
  cost := private.move_stock(b, pid, tid, 'adjustment', delta, null, d, false, left(why,300));
  update transactions set amount = round(abs(delta)*coalesce(cost,0),2) where id = tid;
  return tid;
end $$;

-- Returned goods reduce revenue. The value first clears what the customer still owes; any rest is paid back.
create function private.post_refund(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare d date := private.check_date(b,(private.txt(p,'date'))::date); sid uuid := (private.txt(p,'sale_id'))::uuid;
  s sales; it jsonb; si sale_items; q numeric; net numeric := 0; tx numeric := 0; n1 numeric; t1 numeric; gross numeric;
  cred numeric; cash numeric; tid uuid; rid uuid; rs boolean; moved boolean; summary text := '';
begin
  tid := private.replayed(b,p); if tid is not null then return tid; end if;
  select * into s from sales where id = sid and business_id = b for update;
  if not found or s.voided or s.is_opening then perform private.fail('That sale cannot be refunded.'); end if;
  if d < s.sale_date then perform private.fail('The refund date is before the sale.'); end if;
  if private.txt(p,'reason') is null then perform private.fail('Give a reason for the refund.'); end if;
  tid := private.new_txn(b,'refund',d,0,'',p,s.customer_id);
  create temp table if not exists _refund_lines (item uuid, qty numeric, net numeric, rs boolean, cost numeric) on commit drop;
  truncate _refund_lines;
  for it in select * from jsonb_array_elements(coalesce(p->'items','[]')) loop
    q := private.num(it,'quantity',0); continue when q = 0;
    if q < 0 then perform private.fail('Returned quantity cannot be negative.'); end if;
    select * into si from sale_items where id = (private.txt(it,'sale_item_id'))::uuid and sale_id = sid and business_id = b for update;
    if not found then perform private.fail('That item is not part of this sale.'); end if;
    if si.returned_qty + q > si.quantity then
      perform private.fail(format('Only %s of %s can still be returned.', trim_scale(si.quantity - si.returned_qty), si.description)); end if;
    n1 := round(si.net_amount*(si.returned_qty+q)/si.quantity,2) - round(si.net_amount*si.returned_qty/si.quantity,2);
    t1 := round(si.tax_amount*(si.returned_qty+q)/si.quantity,2) - round(si.tax_amount*si.returned_qty/si.quantity,2);
    net := net + n1; tx := tx + t1;
    select exists(select 1 from inventory_movements where transaction_id = s.transaction_id and product_id = si.product_id and kind='sale') into moved;
    rs := coalesce((it->>'restock')::boolean,false) and si.product_id is not null and moved;
    if rs then perform private.move_stock(b, si.product_id, tid, 'return', q, si.unit_cost, d); end if;
    update sale_items set returned_qty = returned_qty + q where id = si.id;
    insert into _refund_lines values (si.id, q, n1, rs, si.unit_cost);
    summary := summary || case when summary <> '' then ', ' else '' end || trim_scale(q) || ' ' || si.description;
  end loop;
  gross := net + tx;
  if summary = '' then perform private.fail('Enter how many items were returned.'); end if;
  cred := least(gross, s.outstanding); cash := gross - cred;
  insert into refunds (business_id, transaction_id, sale_id, refund_date, net_amount, tax_amount, credited, cash_returned)
  values (b,tid,sid,d,net,tx,cred,cash) returning id into rid;
  insert into refund_items (business_id, refund_id, sale_item_id, quantity, net_amount, restocked, unit_cost)
    select b, rid, item, qty, _refund_lines.net, _refund_lines.rs, cost from _refund_lines;
  update sales set credited = credited + cred, updated_at = now() where id = sid;
  if cash > 0 then
    insert into payments (business_id, transaction_id, direction, purpose, sale_id, customer_id, amount, method, paid_on, note)
    values (b,tid,'out','refund',sid,s.customer_id,cash,coalesce(private.txt(p,'payment_method'),'Cash'),d,private.txt(p,'reason'));
  end if;
  update transactions set amount = gross, description = left('Returned '||summary,500) where id = tid;
  return tid;
end $$;

create function private.post_writeoff(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare d date := private.check_date(b,(private.txt(p,'date'))::date); s sales; amt numeric; why text := private.txt(p,'reason'); tid uuid;
begin
  tid := private.replayed(b,p); if tid is not null then return tid; end if;
  select * into s from sales where id = (private.txt(p,'sale_id'))::uuid and business_id = b for update;
  if not found or s.voided or s.outstanding = 0 then perform private.fail('That balance is already settled.'); end if;
  if why is null then perform private.fail('Give a reason for writing off this debt.'); end if;
  amt := round(private.num(p,'amount',s.outstanding),2);
  if amt <= 0 or amt > s.outstanding then perform private.fail(format('Enter an amount up to %s.', private.money(s.outstanding))); end if;
  tid := private.new_txn(b,'debt_writeoff',d,amt,'Debt written off: '||why,p || jsonb_build_object('source_id', s.transaction_id),s.customer_id);
  update sales set credited = credited + amt, updated_at = now() where id = s.id;
  -- A loss, but no cash leaves. Old balances were never counted as revenue, so they are not counted as a loss either.
  if not s.is_opening then
    insert into expenses (business_id, transaction_id, expense_date, category, description, amount)
    values (b,tid,d,'Bad debt',left(why,300),amt);
  end if;
  return tid;
end $$;

-- Voiding keeps the record, reverses its effects and writes the reason to the audit history.
create function private.void_txn(b uuid, tid uuid, why text, allow_negative boolean default false) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare t transactions; s sales; r refunds; pay payments;
begin
  select * into t from transactions where id = tid and business_id = b for update;
  if not found then perform private.fail('That record was not found.'); end if;
  if t.status = 'voided' then perform private.fail('That record is already voided.'); end if;
  if nullif(trim(why),'') is null then perform private.fail('Give a reason for voiding this record.'); end if;

  if t.type in ('sale','credit_sale','opening_balance') then
    select * into s from sales where transaction_id = tid for update;
    if exists (select 1 from refunds where sale_id = s.id and not voided) then
      perform private.fail('This sale has a refund. Void the refund first.', 'HAS_DEPENDENTS'); end if;
    if exists (select 1 from payments where sale_id = s.id and transaction_id <> tid and not voided) then
      perform private.fail('The customer has made payments on this sale. Void those payments first.', 'HAS_DEPENDENTS'); end if;
    if s.credited > 0 then perform private.fail('Part of this debt was written off. Void the write-off first.', 'HAS_DEPENDENTS'); end if;
    perform private.reverse_movements(b, tid, true);
    update sales set voided = true, updated_at = now() where id = s.id;
    update invoices set status = 'void', updated_at = now() where sale_id = s.id and status = 'issued';
  elsif t.type = 'expense' then
    update expenses set voided = true where transaction_id = tid;
  elsif t.type = 'customer_payment' then
    for pay in select * from payments where transaction_id = tid and not voided order by sale_id loop
      select * into s from sales where id = pay.sale_id for update;
      if exists (select 1 from refunds where sale_id = s.id and not voided and cash_returned > 0) then
        perform private.fail('Money was refunded on this sale after the payment. Void the refund first.', 'HAS_DEPENDENTS'); end if;
      update sales set amount_paid = amount_paid - pay.amount, updated_at = now() where id = s.id;
    end loop;
  elsif t.type = 'stock_purchase' then
    if exists (select 1 from payments pm join purchases pu on pu.id = pm.purchase_id
               where pu.transaction_id = tid and pm.transaction_id <> tid and not pm.voided) then
      perform private.fail('You have made later payments on this purchase. Void those payments first.', 'HAS_DEPENDENTS'); end if;
    perform private.reverse_movements(b, tid, allow_negative);
    update purchases set voided = true where transaction_id = tid;
  elsif t.type = 'supplier_payment' then
    for pay in select * from payments where transaction_id = tid and not voided order by purchase_id loop
      update purchases set amount_paid = amount_paid - pay.amount where id = pay.purchase_id;
    end loop;
  elsif t.type = 'stock_adjustment' then
    perform private.reverse_movements(b, tid, allow_negative);
  elsif t.type = 'refund' then
    select * into r from refunds where transaction_id = tid;
    perform 1 from sales where id = r.sale_id for update;
    update sales set credited = credited - r.credited, updated_at = now() where id = r.sale_id;
    update sale_items si set returned_qty = si.returned_qty - ri.quantity
      from (select sale_item_id, sum(quantity) quantity from refund_items where refund_id = r.id group by 1) ri where si.id = ri.sale_item_id;
    perform private.reverse_movements(b, tid, allow_negative);
    update refunds set voided = true where id = r.id;
  elsif t.type = 'debt_writeoff' then
    update sales set credited = credited - t.amount, updated_at = now() where transaction_id = t.source_id;
    update expenses set voided = true where transaction_id = tid;
  end if;
  update payments set voided = true where transaction_id = tid;
  update transactions set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = left(why,500) where id = tid;
  perform private.audit(b,'void',t.type,tid,to_jsonb(t),null,why);
end $$;

create function private.post_record(b uuid, kind text, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return case kind
    when 'sale' then private.post_sale(b,p)
    when 'expense' then private.post_expense(b,p)
    when 'customer_payment' then private.post_customer_payment(b,p)
    when 'debt' then private.post_opening_balance(b,p)
    when 'stock_purchase' then private.post_purchase(b,p)
    when 'supplier_payment' then private.post_supplier_payment(b,p)
    when 'stock_adjustment' then private.post_adjustment(b,p)
    when 'refund' then private.post_refund(b,p)
    when 'other_income' then private.post_other_income(b,p)
    when 'debt_writeoff' then private.post_writeoff(b,p)
  end;
end $$;

-- ---------------------------------------------------------------- public API
create function public.record_transaction(b uuid, kind text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare tid uuid; old uuid := (private.txt(p,'corrects_id'))::uuid; otype text;
begin
  perform private.require_member(b);
  if kind is null or kind not in ('sale','expense','customer_payment','debt','stock_purchase','supplier_payment','stock_adjustment',
    'refund','other_income','debt_writeoff') then perform private.fail('Unknown record type.'); end if;
  if kind in ('debt_writeoff','stock_adjustment') or old is not null then perform private.require_member(b,'{owner,manager}'); end if;
  p := p - 'source' - 'source_id';
  -- A repeated submit must not try to void the old record again.
  tid := private.replayed(b,p);
  if tid is null then
    if old is not null then
      select type into otype from transactions where id = old and business_id = b;
      if otype is null then perform private.fail('The record being corrected was not found.'); end if;
      if (case otype when 'credit_sale' then 'sale' when 'opening_balance' then 'debt' else otype end) <> kind then
        perform private.fail('A correction must be the same type of record.'); end if;
      if exists (select 1 from invoices i join sales s on s.id = i.sale_id where s.transaction_id = old and i.status = 'issued') then
        perform private.fail('This sale has an invoice. Void the invoice, then create a corrected one.'); end if;
      perform private.void_txn(b, old, coalesce(private.txt(p,'correction_reason'),'Corrected by owner'), true);
    end if;
    tid := private.post_record(b,kind,p);
  end if;
  return (select jsonb_build_object('id',id,'txn_no',txn_no,'type',type,'amount',amount) from transactions where id = tid);
end $$;

create function public.void_transaction(b uuid, txn uuid, reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin perform private.require_member(b,'{owner,manager}'); perform private.void_txn(b,txn,reason); end $$;

-- Notes and due dates can change without reposting; amounts cannot.
create function public.update_transaction_details(b uuid, txn uuid, new_notes text, new_due date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare t transactions; s sales;
begin
  perform private.require_member(b,'{owner,manager}');
  select * into t from transactions where id = txn and business_id = b and status = 'posted' for update;
  if not found then perform private.fail('That record was not found or has been voided.'); end if;
  select * into s from sales where transaction_id = txn;
  if new_due is not null and s.id is null then perform private.fail('Only sales and debts have a due date.'); end if;
  if new_due < s.sale_date then perform private.fail('The due date is before the sale date.'); end if;
  update transactions set notes = nullif(trim(new_notes),'') where id = txn;
  if s.id is not null then update sales set due_date = new_due, updated_at = now() where id = s.id; end if;
  perform private.audit(b,'update',t.type,txn,jsonb_build_object('notes',t.notes,'due_date',s.due_date),
    jsonb_build_object('notes',new_notes,'due_date',new_due));
end $$;

create function private.save_product(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare pid uuid := (private.txt(p,'id'))::uuid; old products; cat uuid; catname text := private.txt(p,'category');
  cost numeric := round(private.num(p,'cost_price'),2); opening numeric := private.num(p,'opening_stock',0);
  svc boolean := coalesce((p->>'is_service')::boolean,false); supp uuid := private.resolve_supplier(b,p);
begin
  if private.txt(p,'name') is null then perform private.fail('Enter a product name.'); end if;
  if cost < 0 or private.num(p,'selling_price') < 0 or opening < 0 or private.num(p,'low_stock_threshold') < 0 then
    perform private.fail('Prices and quantities cannot be negative.'); end if;
  if private.txt(p,'sku') is not null and exists (select 1 from products where business_id = b and archived_at is null
      and lower(sku) = lower(private.txt(p,'sku')) and id is distinct from pid) then
    perform private.fail('Another product already uses that code.'); end if;
  if catname is not null then
    select id into cat from product_categories where business_id = b and lower(name) = lower(catname);
    if cat is null then insert into product_categories (business_id,name) values (b,catname) returning id into cat; end if;
  end if;
  if pid is null then
    insert into products (business_id,name,sku,category_id,supplier_id,description,is_service,cost_price,avg_cost,selling_price,low_stock_threshold)
    values (b,private.txt(p,'name'),private.txt(p,'sku'),cat,supp,private.txt(p,'description'),svc,cost,cost,
      round(private.num(p,'selling_price'),2),case when svc then 0 else private.num(p,'low_stock_threshold',0) end) returning id into pid;
    if opening > 0 and not svc then
      perform private.move_stock(b,pid,null,'opening',opening,cost,private.business_today(b),false,'Opening stock');
    end if;
    perform private.audit(b,'create','product',pid,null,p);
  else
    select * into old from products where id = pid and business_id = b for update;
    if not found then perform private.fail('That product was not found.'); end if;
    if svc <> old.is_service and exists (select 1 from inventory_movements where product_id = pid) then
      perform private.fail('This product has stock history, so it cannot become a service.'); end if;
    update products set name = private.txt(p,'name'), sku = private.txt(p,'sku'), category_id = cat, supplier_id = supp,
      description = private.txt(p,'description'), is_service = svc, selling_price = round(private.num(p,'selling_price'),2),
      low_stock_threshold = case when svc then 0 else private.num(p,'low_stock_threshold',0) end,
      cost_price = cost,
      -- Entering a different cost revalues the stock on hand. Past sales keep the cost they were sold at.
      avg_cost = case when cost is distinct from old.cost_price then cost else avg_cost end,
      updated_at = now() where id = pid;
    perform private.audit(b,'update','product',pid,to_jsonb(old),p);
  end if;
  return pid;
end $$;

create function public.save_product(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
begin perform private.require_member(b,'{owner,manager}'); return private.save_product(b,p); end $$;

create function public.archive_record(b uuid, entity text, rid uuid, archive boolean default true) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.require_member(b,'{owner,manager}');
  if entity not in ('products','customers','suppliers') then perform private.fail('Unknown record type.'); end if;
  if entity = 'customers' and archive and exists (select 1 from sales where business_id = b and customer_id = rid and not voided and outstanding > 0) then
    perform private.fail('This customer still owes money. Settle the balance first.'); end if;
  if entity = 'suppliers' and archive and exists (select 1 from purchases where business_id = b and supplier_id = rid and not voided and outstanding > 0) then
    perform private.fail('You still owe this supplier. Settle the balance first.'); end if;
  execute format('update public.%I set archived_at = $1, updated_at = now() where id = $2 and business_id = $3', entity)
    using case when archive then now() end, rid, b;
  perform private.audit(b, case when archive then 'archive' else 'restore' end, entity, rid, null, null);
end $$;

create function public.create_business(p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare bid uuid; uid uuid := auth.uid();
begin
  if uid is null or exists (select 1 from profiles where id = uid and suspended_at is not null) then
    perform private.fail('Sign in to continue.', 'FORBIDDEN'); end if;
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

-- ---------------------------------------------------------------- scanning and importing
create function private.find_duplicate(b uuid, kind text, p jsonb) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select t.txn_no from transactions t left join customers c on c.id = t.customer_id
  where t.business_id = b and t.status = 'posted' and t.txn_date = (private.txt(p,'date'))::date
    and case when t.type = 'credit_sale' then 'sale' when t.type = 'opening_balance' then 'debt' else t.type end = kind
    and t.amount = round(coalesce(private.num(p,'amount'), (select sum(coalesce(private.num(x,'line_total'),
          private.num(x,'quantity') * coalesce(private.num(x,'unit_price'), private.num(x,'unit_cost'))))
          from jsonb_array_elements(coalesce(p->'items','[]')) x) - private.num(p,'discount',0)),2)
    and (kind = 'expense' or private.txt(p,'customer_name') is null and private.txt(p,'customer_id') is null and t.customer_id is null
         or c.id::text = p->>'customer_id' or lower(c.name) = lower(private.txt(p,'customer_name')))
    and (kind <> 'expense' or exists (select 1 from expenses e where e.transaction_id = t.id and e.category = coalesce(private.txt(p,'category'),'Other')))
  limit 1 $$;

-- Posts one reviewed extraction. The record and its confirmed status change together or not at all.
create function public.confirm_extraction(b uuid, extraction uuid, kind text, p jsonb, force boolean default false) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare e document_extractions; dt text; tid uuid; dup text;
begin
  perform private.require_member(b);
  select * into e from document_extractions where id = extraction and business_id = b for update;
  if not found then perform private.fail('That record was not found.'); end if;
  if e.status = 'confirmed' then return jsonb_build_object('id',e.transaction_id,'already',true); end if;
  if kind not in ('sale','expense','customer_payment','debt','stock_purchase','other_income') then perform private.fail('Choose what kind of record this is.'); end if;
  if private.txt(p,'date') is null then perform private.fail('Choose the date of this record.'); end if;
  if not force then
    dup := private.find_duplicate(b,kind,p);
    if dup is not null then perform private.fail(format('This looks the same as %s, which is already recorded.', dup), 'DUPLICATE'); end if;
  end if;
  select d.kind into dt from uploaded_documents d where d.id = e.document_id;
  tid := private.post_record(b,kind,(p - 'idempotency_key' - 'corrects_id') ||
    jsonb_build_object('source',case when dt = 'note' then 'note' else 'scan' end,'source_id',e.document_id));
  update document_extractions set status='confirmed', kind=confirm_extraction.kind, confirmed_data=p, transaction_id=tid,
    reviewed_by=auth.uid(), reviewed_at=now() where id = extraction;
  update uploaded_documents set status='done', updated_at=now() where id = e.document_id
    and not exists (select 1 from document_extractions x where x.document_id = e.document_id and x.status='pending');
  return (select jsonb_build_object('id',id,'txn_no',txn_no) from transactions where id = tid);
end $$;

create function public.reject_extraction(b uuid, extraction uuid, restore boolean default false) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare did uuid;
begin
  perform private.require_member(b);
  update document_extractions set status = case when restore then 'pending' else 'rejected' end, reviewed_by=auth.uid(), reviewed_at=now()
    where id = extraction and business_id = b and status = case when restore then 'rejected' else 'pending' end returning document_id into did;
  if did is null then perform private.fail('That record has already been reviewed.'); end if;
  update uploaded_documents d set updated_at = now(), status = case when exists
    (select 1 from document_extractions x where x.document_id = did and x.status='pending') then 'review' else 'done' end where d.id = did;
end $$;

-- Each row succeeds or fails on its own. Failed rows are kept with the reason.
create function public.commit_import(b uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare bid uuid; r jsonb; k text; rec jsonb; fp text; tid uuid; st text; err text; ok int:=0; dup int:=0; bad int:=0; seen jsonb := '{}'; occ int;
begin
  perform private.require_member(b,'{owner,manager}');
  if jsonb_array_length(coalesce(p->'rows','[]')) = 0 then perform private.fail('There are no rows to import.'); end if;
  if jsonb_array_length(p->'rows') > 2000 then perform private.fail('Import up to 2,000 rows at a time.'); end if;
  insert into import_batches (business_id,file_name,file_sha256,total_rows,created_by)
  values (b,left(coalesce(private.txt(p,'file_name'),'file'),255),private.txt(p,'file_sha256'),jsonb_array_length(p->'rows'),auth.uid()) returning id into bid;
  for r in select * from jsonb_array_elements(p->'rows') loop
    k := private.txt(r,'kind'); rec := coalesce(r->'record','{}'); tid := null; err := private.txt(r,'error');
    -- Identical lines inside one file are separate records; the same line in a later file is a duplicate.
    fp := md5(coalesce(k,'') || rec::text); occ := coalesce((seen->>fp)::int,0) + 1; seen := seen || jsonb_build_object(fp,occ);
    fp := fp || ':' || occ;
    if err is not null then st := 'failed';
    elsif exists (select 1 from import_rows where business_id=b and fingerprint=fp and status='imported') then
      st := 'duplicate'; err := 'Already imported before.';
    elsif k = 'product' and exists (select 1 from products where business_id=b and archived_at is null and lower(name)=lower(private.txt(rec,'name'))) then
      st := 'duplicate'; err := 'A product with this name already exists.';
    else
      begin
        if k = 'product' then perform private.save_product(b, rec - 'id');
        elsif k in ('sale','expense','customer_payment','debt','other_income') then
          tid := private.post_record(b,k,rec || jsonb_build_object('source','import','source_id',bid,
            'adjust_stock',coalesce((p->>'adjust_stock')::boolean,false),'allow_negative',true));
        else perform private.fail('This row has no transaction type.'); end if;
        st := 'imported';
      exception when others then st := 'failed';
        err := case when sqlstate = 'P0001' then sqlerrm else 'This row has a value that could not be read.' end;
      end;
    end if;
    insert into import_rows (business_id,batch_id,row_number,kind,data,fingerprint,status,error,transaction_id)
    values (b,bid,coalesce((r->>'row_number')::int,0),k,coalesce(r->'raw',rec),fp,st,err,tid);
    if st='imported' then ok:=ok+1; elsif st='duplicate' then dup:=dup+1; else bad:=bad+1; end if;
  end loop;
  update import_batches set imported_rows=ok, duplicate_rows=dup, failed_rows=bad where id=bid;
  perform private.audit(b,'import','import_batch',bid,null,jsonb_build_object('imported',ok,'duplicates',dup,'failed',bad));
  return jsonb_build_object('batch_id',bid,'imported',ok,'duplicates',dup,'failed',bad);
end $$;

-- ---------------------------------------------------------------- quotations and invoices
create function private.doc_totals(p jsonb, out items jsonb, out subtotal numeric, out discount numeric, out charges numeric,
  out tax_rate numeric, out tax numeric, out total numeric)
language plpgsql immutable as $$
declare x jsonb; q numeric; u numeric; i int := 0;
begin
  items := '[]'; subtotal := 0;
  for x in select * from jsonb_array_elements(coalesce(p->'items','[]')) loop
    i := i + 1; q := private.num(x,'quantity'); u := round(private.num(x,'unit_price'),2);
    if private.txt(x,'description') is null then perform private.fail(format('Describe item %s.', i)); end if;
    if q is null or q <= 0 then perform private.fail(format('Enter a quantity above zero for item %s.', i)); end if;
    if u is null or u < 0 then perform private.fail(format('Enter a price for item %s.', i)); end if;
    subtotal := subtotal + round(q*u,2);
    items := items || jsonb_build_array(jsonb_build_object('product_id',private.txt(x,'product_id'),'description',left(private.txt(x,'description'),300),
      'quantity',q,'unit_price',u,'line_total',round(q*u,2)));
  end loop;
  if i = 0 then perform private.fail('Add at least one item.'); end if;
  if i > 100 then perform private.fail('A document can have at most 100 items.'); end if;
  discount := round(private.num(p,'discount',0),2); charges := round(private.num(p,'charges',0),2); tax_rate := private.num(p,'tax_rate',0);
  if discount < 0 or discount > subtotal then perform private.fail('The discount must be between zero and the subtotal.'); end if;
  if charges < 0 then perform private.fail('Additional charges cannot be negative.'); end if;
  if tax_rate < 0 or tax_rate > 100 then perform private.fail('Enter a tax rate between 0 and 100.'); end if;
  tax := round((subtotal - discount + charges) * tax_rate / 100, 2);
  total := subtotal - discount + charges + tax;
end $$;

create function public.save_quotation(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare t record; qid uuid := (private.txt(p,'id'))::uuid; cust uuid; nm text; d date := coalesce((private.txt(p,'issue_date'))::date,private.business_today(b));
  ex date; st text;
begin
  perform private.require_member(b);
  select * into t from private.doc_totals(p);
  ex := coalesce((private.txt(p,'expiry_date'))::date, d + (select quote_validity_days from businesses where id=b));
  if ex < d then perform private.fail('The expiry date is before the quotation date.'); end if;
  if private.txt(p,'customer_id') is not null then cust := private.resolve_customer(b,p); end if;
  nm := coalesce(private.txt(p,'customer_name'),(select name from customers where id=cust));
  if nm is null then perform private.fail('Enter the customer''s name.'); end if;
  if qid is null then
    insert into quotations (business_id,number,customer_id,customer_name,customer_contact,issue_date,expiry_date,subtotal,discount,charges,charges_label,tax_rate,tax,total,notes,terms,created_by)
    values (b,private.next_number(b,'quotation','QT',extract(year from d)::int,4),cust,nm,private.txt(p,'customer_contact'),d,ex,t.subtotal,t.discount,t.charges,
      private.txt(p,'charges_label'),t.tax_rate,t.tax,t.total,private.txt(p,'notes'),private.txt(p,'terms'),auth.uid()) returning id into qid;
  else
    select status into st from quotations where id=qid and business_id=b for update;
    if st is distinct from 'draft' then perform private.fail('Only a draft can be edited. Duplicate this quotation to make changes.'); end if;
    update quotations set customer_id=cust,customer_name=nm,customer_contact=private.txt(p,'customer_contact'),issue_date=d,expiry_date=ex,subtotal=t.subtotal,
      discount=t.discount,charges=t.charges,charges_label=private.txt(p,'charges_label'),tax_rate=t.tax_rate,tax=t.tax,total=t.total,notes=private.txt(p,'notes'),
      terms=private.txt(p,'terms'),updated_at=now() where id=qid;
    delete from quotation_items where quotation_id=qid;
  end if;
  insert into quotation_items (business_id,quotation_id,product_id,position,description,quantity,unit_price,line_total)
  select b,qid,(x->>'product_id')::uuid,n,x->>'description',(x->>'quantity')::numeric,(x->>'unit_price')::numeric,(x->>'line_total')::numeric
  from jsonb_array_elements(t.items) with ordinality a(x,n);
  return qid;
end $$;

create function public.set_quotation_status(b uuid, quotation uuid, new_status text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare st text;
begin
  perform private.require_member(b);
  select status into st from quotations where id=quotation and business_id=b for update;
  if st is null then perform private.fail('That quotation was not found.'); end if;
  if not (case st when 'draft' then array['sent','accepted','rejected','expired'] when 'sent' then array['accepted','rejected','expired']
            when 'accepted' then array['rejected'] when 'rejected' then array['accepted'] when 'expired' then array['sent','accepted'] else '{}' end) @> array[new_status] then
    perform private.fail(format('A quotation that is %s cannot be marked %s.', st, new_status)); end if;
  update quotations set status=new_status, updated_at=now() where id=quotation;
  perform private.audit(b,'status','quotation',quotation,jsonb_build_object('status',st),jsonb_build_object('status',new_status));
end $$;

create function private.payload_from_quotation(b uuid, qid uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('customer_id',q.customer_id,'customer_name',q.customer_name,'customer_contact',q.customer_contact,'discount',q.discount,
    'charges',q.charges,'charges_label',q.charges_label,'tax_rate',q.tax_rate,'notes',q.notes,'terms',q.terms,
    'items',(select jsonb_agg(jsonb_build_object('product_id',i.product_id,'description',i.description,'quantity',i.quantity,'unit_price',i.unit_price) order by i.position)
             from quotation_items i where i.quotation_id=q.id))
  from quotations q where q.id=qid and q.business_id=b $$;

create function public.duplicate_quotation(b uuid, quotation uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare p jsonb;
begin
  perform private.require_member(b); p := private.payload_from_quotation(b,quotation);
  if p is null then perform private.fail('That quotation was not found.'); end if;
  return public.save_quotation(b,p);
end $$;

create function public.save_invoice(b uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare t record; iid uuid := (private.txt(p,'id'))::uuid; cust uuid; nm text; d date := coalesce((private.txt(p,'issue_date'))::date,private.business_today(b)); due date; st text;
begin
  perform private.require_member(b);
  select * into t from private.doc_totals(p);
  due := coalesce((private.txt(p,'due_date'))::date, d + 7);
  if due < d then perform private.fail('The due date is before the invoice date.'); end if;
  if private.txt(p,'customer_id') is not null then cust := private.resolve_customer(b,p); end if;
  nm := coalesce(private.txt(p,'customer_name'),(select name from customers where id=cust));
  if nm is null then perform private.fail('Enter the customer''s name.'); end if;
  if iid is null then
    insert into invoices (business_id,number,quotation_id,customer_id,customer_name,customer_contact,issue_date,due_date,subtotal,discount,charges,charges_label,tax_rate,tax,total,notes,terms,created_by)
    values (b,private.next_number(b,'invoice','INV',extract(year from d)::int,4),(private.txt(p,'_quotation_id'))::uuid,cust,nm,private.txt(p,'customer_contact'),d,due,t.subtotal,
      t.discount,t.charges,private.txt(p,'charges_label'),t.tax_rate,t.tax,t.total,private.txt(p,'notes'),private.txt(p,'terms'),auth.uid()) returning id into iid;
  else
    select status into st from invoices where id=iid and business_id=b for update;
    if st is distinct from 'draft' then perform private.fail('An issued invoice cannot be edited. Void it and create a new one.'); end if;
    update invoices set customer_id=cust,customer_name=nm,customer_contact=private.txt(p,'customer_contact'),issue_date=d,due_date=due,subtotal=t.subtotal,discount=t.discount,
      charges=t.charges,charges_label=private.txt(p,'charges_label'),tax_rate=t.tax_rate,tax=t.tax,total=t.total,notes=private.txt(p,'notes'),terms=private.txt(p,'terms'),updated_at=now() where id=iid;
    delete from invoice_items where invoice_id=iid;
  end if;
  insert into invoice_items (business_id,invoice_id,product_id,position,description,quantity,unit_price,line_total)
  select b,iid,(x->>'product_id')::uuid,n,x->>'description',(x->>'quantity')::numeric,(x->>'unit_price')::numeric,(x->>'line_total')::numeric
  from jsonb_array_elements(t.items) with ordinality a(x,n);
  return iid;
end $$;

-- Converting only creates a draft invoice. Nothing is counted as sold until it is issued.
create function public.convert_quotation(b uuid, quotation uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare st text; iid uuid;
begin
  perform private.require_member(b);
  select status into st from quotations where id=quotation and business_id=b for update;
  if st is null then perform private.fail('That quotation was not found.'); end if;
  select id into iid from invoices where quotation_id=quotation and status<>'void';
  if iid is not null then return iid; end if;
  if st not in ('accepted','converted') then perform private.fail('Mark the quotation as accepted before creating an invoice.'); end if;
  iid := public.save_invoice(b, private.payload_from_quotation(b,quotation) || jsonb_build_object('_quotation_id',quotation));
  update quotations set status='converted', updated_at=now() where id=quotation;
  perform private.audit(b,'convert','quotation',quotation,null,jsonb_build_object('invoice_id',iid));
  return iid;
end $$;

-- Issuing records the sale, once. Payments after this are debt collection, not revenue.
create function public.issue_invoice(b uuid, invoice uuid, p jsonb default '{}') returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v invoices; tid uuid; sid uuid; cust uuid;
begin
  perform private.require_member(b);
  select * into v from invoices where id=invoice and business_id=b for update;
  if not found then perform private.fail('That invoice was not found.'); end if;
  if v.status='issued' then return v.sale_id; end if;
  if v.status='void' then perform private.fail('This invoice is void.'); end if;
  if v.sale_id is null then
    tid := private.post_sale(b, jsonb_build_object('date',v.issue_date,'due_date',v.due_date,'customer_id',v.customer_id,'customer_name',v.customer_name,
      'discount',v.discount,'charges',v.charges,'tax',v.tax,'amount_paid',private.num(p,'amount_paid',0),'payment_method',private.txt(p,'payment_method'),
      'allow_negative',coalesce((p->>'allow_negative')::boolean,false),'source','invoice','source_id',v.id,'notes','Invoice '||v.number,
      'items',(select jsonb_agg(jsonb_build_object('product_id',i.product_id,'description',i.description,'quantity',i.quantity,'unit_price',i.unit_price) order by i.position)
               from invoice_items i where i.invoice_id=v.id)));
    select id, customer_id into sid, cust from sales where transaction_id=tid;
    update invoices set status='issued', sale_id=sid, created_sale=true, customer_id=cust, updated_at=now() where id=invoice;
  end if;
  return sid;
end $$;

-- An invoice for a sale that is already recorded: linked, never counted again.
create function public.invoice_from_sale(b uuid, sale uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare s sales; iid uuid; nm text; ph text;
begin
  perform private.require_member(b);
  select * into s from sales where id=sale and business_id=b for update;
  if not found or s.voided or s.is_opening then perform private.fail('An invoice cannot be created for this record.'); end if;
  select id into iid from invoices where sale_id=sale and status<>'void'; if iid is not null then return iid; end if;
  select name,phone into nm,ph from customers where id=s.customer_id;
  insert into invoices (business_id,number,status,sale_id,customer_id,customer_name,customer_contact,issue_date,due_date,subtotal,discount,charges,tax_rate,tax,total,terms,created_by)
  values (b,private.next_number(b,'invoice','INV',extract(year from s.sale_date)::int,4),'issued',sale,s.customer_id,coalesce(nm,'Walk-in customer'),ph,s.sale_date,
    coalesce(s.due_date,s.sale_date),s.subtotal,s.discount,s.charges,
    case when s.total - s.tax > 0 then round(s.tax*100/(s.total-s.tax),2) else 0 end,s.tax,s.total,(select default_terms from businesses where id=b),auth.uid()) returning id into iid;
  insert into invoice_items (business_id,invoice_id,product_id,position,description,quantity,unit_price,line_total)
  select b,iid,product_id,position,description,quantity,unit_price,line_total from sale_items where sale_id=sale;
  return iid;
end $$;

create function public.void_invoice(b uuid, invoice uuid, reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v invoices; tid uuid;
begin
  perform private.require_member(b,'{owner,manager}');
  select * into v from invoices where id=invoice and business_id=b for update;
  if not found or v.status='void' then perform private.fail('This invoice is already void.'); end if;
  if nullif(trim(reason),'') is null then perform private.fail('Give a reason for voiding this invoice.'); end if;
  if v.created_sale then
    select transaction_id into tid from sales where id=v.sale_id;
    perform private.void_txn(b,tid,reason);
  end if;
  update invoices set status='void', updated_at=now() where id=invoice;
  if v.quotation_id is not null then update quotations set status='accepted', updated_at=now() where id=v.quotation_id and status='converted'; end if;
  perform private.audit(b,'void','invoice',invoice,jsonb_build_object('status',v.status),jsonb_build_object('status','void'),reason);
end $$;
