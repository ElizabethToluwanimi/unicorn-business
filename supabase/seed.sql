-- DEVELOPMENT ONLY. Fills one empty business with invented sample records.
-- 1. Register in the app and create a business.  2. Put that email below.  3. Run this file in the SQL editor.
-- It stops if the business already has records, so it can never mix with real ones.
select set_config('seed.email', coalesce(nullif(current_setting('seed.email', true), ''), 'you@example.com'), false);

do $$
declare u uuid; b uuid; today date; d date; i int; p uuid[]; c text[] := array['Ronke Alabi','Chidinma Eze','Halima Sani','Tamuno Briggs','Yetunde Coker','Ifeoma Nnaji']; r jsonb; pick int; n int; px numeric[] := array[30000,18000,8500,15000,3500]; tid uuid; who text;
begin
  select id into u from profiles where email = current_setting('seed.email');
  select id into b from businesses where owner_id = u order by created_at desc limit 1;
  if b is null then raise exception 'No business found for %. Edit the email at the top of this file.', current_setting('seed.email'); end if;
  if exists (select 1 from transactions where business_id = b) then raise exception 'This business already has records. Nothing was added.'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
  today := private.business_today(b);
  p := array[
    save_product(b,'{"name":"Ankara dress","category":"Dresses","cost_price":18000,"selling_price":30000,"low_stock_threshold":5}'),
    save_product(b,'{"name":"Plain shirt","category":"Shirts","cost_price":10500,"selling_price":18000,"low_stock_threshold":6}'),
    save_product(b,'{"name":"Headtie","category":"Accessories","cost_price":4800,"selling_price":8500,"low_stock_threshold":8}'),
    save_product(b,'{"name":"Beaded bag","category":"Accessories","cost_price":9000,"selling_price":15000,"low_stock_threshold":4}'),
    save_product(b,'{"name":"Amendment","category":"Services","is_service":true,"selling_price":3500}')];
  perform record_transaction(b,'stock_purchase',jsonb_build_object('date',today-75,'supplier_name','Balogun Textiles','amount_paid',900000,'payment_method','Bank transfer','items',jsonb_build_array(
    jsonb_build_object('product_id',p[1],'quantity',45,'unit_cost',18000),jsonb_build_object('product_id',p[2],'quantity',40,'unit_cost',10500),
    jsonb_build_object('product_id',p[3],'quantity',24,'unit_cost',4800),jsonb_build_object('product_id',p[4],'quantity',26,'unit_cost',9000))));
  for i in 0..70 loop
    d := today - 70 + i; continue when extract(isodow from d) = 7;
    pick := 1 + (i * 7) % 5; n := 1 + (i * 3) % 2; who := c[1 + (i * 5) % 6];
    perform record_transaction(b,'sale',jsonb_build_object('date',d,'customer_name',case when i % 3 <> 1 then who end,'allow_negative',true,'payment_method',(array['Cash','Bank transfer','POS'])[1 + i % 3],
      'items',case when pick = 5 then '[]'::jsonb else jsonb_build_array(jsonb_build_object('product_id',p[pick],'quantity',n,'unit_price',px[pick])) end || jsonb_build_array(jsonb_build_object('product_id',p[5],'quantity',1,'unit_price',3500)),
      'amount_paid',case when i % 9 = 0 then 2000 else case when pick = 5 then 0 else px[pick] * n end + 3500 end,'due_date',case when i % 9 = 0 then d + 14 end));
    if i % 4 = 0 then perform record_transaction(b,'expense',jsonb_build_object('date',d,'category','Transport','amount',2500 + (i * 130) % 2600,'description','Bus to market')); end if;
    if i % 12 = 5 then perform record_transaction(b,'expense',jsonb_build_object('date',d,'category','Electricity','amount',8000,'description','Fuel for generator')); end if;
  end loop;
  perform record_transaction(b,'expense',jsonb_build_object('date',today-40,'category','Rent','amount',45000)); perform record_transaction(b,'expense',jsonb_build_object('date',today-9,'category','Rent','amount',45000));
  perform record_transaction(b,'expense',jsonb_build_object('date',today,'category','Delivery','amount',3000,'description','Dispatch to Akobo'));
  perform record_transaction(b,'customer_payment',jsonb_build_object('date',today-2,'customer_id',(select customer_id from debts where business_id=b and outstanding>0 order by sale_date limit 1),'amount',1500));
  perform record_transaction(b,'debt',jsonb_build_object('date',today-90,'customer_name','Bukola Adeniran','amount',35000,'due_date',today-20));
  insert into business_goals (business_id,month,metric,target) values (b,date_trunc('month',today)::date,'sales',900000),(b,date_trunc('month',today)::date,'expenses',120000);
  perform save_quotation(b,'{"customer_name":"Halima Sani","customer_contact":"0800 000 0000","items":[{"description":"Aso ebi sewing, 12 women","quantity":12,"unit_price":25000},{"description":"Headties","quantity":12,"unit_price":8500}],"discount":12000,"charges":8000,"charges_label":"Delivery to Ibadan","tax_rate":0,"terms":"50% deposit before sewing starts. Balance on delivery."}');
end $$;
