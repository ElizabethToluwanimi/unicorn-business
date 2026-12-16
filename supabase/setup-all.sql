-- BizMind: complete database setup. Paste ALL of this into the Supabase SQL Editor of an EMPTY project and press Run once.
-- It is all or nothing: if any part fails, nothing is kept and you can safely run it again.
begin;
do $$ begin if to_regclass('public.businesses') is not null then raise exception 'BizMind is already set up here. Nothing was changed. Run check-setup.sql to see its status.'; end if; end $$;

-- ======== 20260101000001_schema.sql ========
-- BizMind schema: tables, constraints and indexes.
-- Money is numeric(14,2); quantities numeric(14,3); average cost numeric(16,4).
-- Composite (business_id, id) foreign keys make cross-business links impossible.

create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------- identity
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '' check (length(full_name) <= 120),
  email text,
  phone text check (length(phone) <= 30),
  suspended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Rows here can only be added with direct database access (see docs/SETUP.md).
create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id),
  name text not null check (length(trim(name)) between 1 and 120),
  category text not null check (length(category) <= 60),
  location text check (length(location) <= 160),
  currency char(3) not null default 'NGN',
  description text check (length(description) <= 500),
  timezone text not null default 'Africa/Lagos',
  address text check (length(address) <= 300),
  phone text check (length(phone) <= 30),
  email text check (length(email) <= 160),
  registration_info text check (length(registration_info) <= 160),
  logo_path text,
  default_terms text check (length(default_terms) <= 3000),
  quote_validity_days int not null default 14 check (quote_validity_days between 1 and 365),
  open_days int[] not null default '{1,2,3,4,5,6}',   -- ISO weekdays
  notification_prefs jsonb not null default
    '{"overdue":true,"low_stock":true,"sales_drop":true,"expense_spike":true,"inactive_customers":true,"monthly_report":true}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.business_members (
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','manager','staff')),
  created_at timestamptz not null default now(),
  primary key (business_id, user_id)
);
create index on public.business_members (user_id);

-- ---------------------------------------------------------------- directory
create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (business_id, id)
);
create unique index on public.product_categories (business_id, lower(name));

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  phone text check (length(phone) <= 30),
  email text check (length(email) <= 160),
  address text check (length(address) <= 300),
  products_supplied text check (length(products_supplied) <= 500),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  phone text check (length(phone) <= 30),
  email text check (length(email) <= 160),
  address text check (length(address) <= 300),
  notes text check (length(notes) <= 1000),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);
create index on public.customers (business_id, lower(name));

create table public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  sku text check (length(sku) <= 60),
  category_id uuid,
  supplier_id uuid,
  description text check (length(description) <= 1000),
  is_service boolean not null default false,
  cost_price numeric(14,2) check (cost_price >= 0),        -- latest cost entered or paid
  avg_cost numeric(16,4) check (avg_cost >= 0),            -- weighted average; null = unknown
  selling_price numeric(14,2) check (selling_price >= 0),
  stock_qty numeric(14,3) not null default 0,              -- maintained by the movement ledger only
  low_stock_threshold numeric(14,3) not null default 0 check (low_stock_threshold >= 0),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, category_id) references public.product_categories(business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers(business_id, id)
);
create unique index on public.products (business_id, lower(sku)) where sku is not null and archived_at is null;
create index on public.products (business_id, lower(name));

-- ---------------------------------------------------------------- financial records
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  txn_no text not null,
  type text not null check (type in ('sale','credit_sale','expense','customer_payment','stock_purchase',
    'supplier_payment','stock_adjustment','refund','other_income','opening_balance','debt_writeoff')),
  status text not null default 'posted' check (status in ('posted','voided')),
  txn_date date not null,
  amount numeric(14,2) not null default 0,    -- display amount; reports never sum this column
  description text not null default '' check (length(description) <= 500),
  notes text check (length(notes) <= 1000),
  customer_id uuid,
  supplier_id uuid,
  source text not null default 'manual' check (source in ('manual','scan','note','import','invoice')),
  source_id uuid,
  idempotency_key uuid,
  corrects_id uuid references public.transactions(id),
  voided_at timestamptz,
  voided_by uuid references public.profiles(id),
  void_reason text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, txn_no),
  foreign key (business_id, customer_id) references public.customers(business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers(business_id, id),
  check ((status = 'voided') = (voided_at is not null))
);
create unique index on public.transactions (business_id, idempotency_key) where idempotency_key is not null;
create index on public.transactions (business_id, txn_date desc, created_at desc);
create index on public.transactions (business_id, type, txn_date);
create index on public.transactions (business_id, customer_id, txn_date desc);
create index on public.transactions (business_id, supplier_id, txn_date desc);

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  transaction_id uuid not null unique,
  customer_id uuid,
  sale_date date not null,
  due_date date,
  is_opening boolean not null default false,               -- debt brought forward, never revenue
  subtotal numeric(14,2) not null check (subtotal >= 0),
  discount numeric(14,2) not null default 0 check (discount >= 0),
  charges numeric(14,2) not null default 0 check (charges >= 0),
  tax numeric(14,2) not null default 0 check (tax >= 0),
  total numeric(14,2) not null check (total >= 0),
  amount_paid numeric(14,2) not null default 0 check (amount_paid >= 0),
  credited numeric(14,2) not null default 0 check (credited >= 0),   -- debt reduced by refunds and write-offs
  outstanding numeric(14,2) generated always as (total - amount_paid - credited) stored,
  voided boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, transaction_id) references public.transactions(business_id, id),
  foreign key (business_id, customer_id) references public.customers(business_id, id),
  check (total = subtotal - discount + charges + tax),
  check (total - amount_paid - credited >= 0),
  check (customer_id is not null or total - amount_paid - credited = 0)
);
create index on public.sales (business_id, sale_date) where not voided;
create index on public.sales (business_id, customer_id) where not voided;
create index on public.sales (business_id, due_date) where not voided;

create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  sale_id uuid not null,
  product_id uuid,
  position int not null,
  description text not null check (length(trim(description)) between 1 and 300),
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  line_total numeric(14,2) not null check (line_total >= 0),
  net_amount numeric(14,2) not null check (net_amount >= 0),   -- after its share of the sale discount
  tax_amount numeric(14,2) not null default 0 check (tax_amount >= 0),
  unit_cost numeric(16,4),                                     -- cost at time of sale; null = unknown
  returned_qty numeric(14,3) not null default 0 check (returned_qty >= 0),
  check (returned_qty <= quantity),
  unique (business_id, id),
  foreign key (business_id, sale_id) references public.sales(business_id, id) on delete cascade,
  foreign key (business_id, product_id) references public.products(business_id, id)
);
create index on public.sale_items (sale_id);
create index on public.sale_items (business_id, product_id);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  transaction_id uuid not null unique,
  sale_id uuid not null,
  refund_date date not null,
  net_amount numeric(14,2) not null check (net_amount >= 0),   -- reduces revenue
  tax_amount numeric(14,2) not null default 0 check (tax_amount >= 0),
  credited numeric(14,2) not null default 0 check (credited >= 0),       -- taken off what the customer owes
  cash_returned numeric(14,2) not null default 0 check (cash_returned >= 0),
  voided boolean not null default false,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  check (net_amount + tax_amount = credited + cash_returned),
  foreign key (business_id, transaction_id) references public.transactions(business_id, id),
  foreign key (business_id, sale_id) references public.sales(business_id, id)
);
create index on public.refunds (business_id, refund_date) where not voided;
create index on public.refunds (sale_id);

create table public.refund_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  refund_id uuid not null,
  sale_item_id uuid not null,
  quantity numeric(14,3) not null check (quantity > 0),
  net_amount numeric(14,2) not null check (net_amount >= 0),
  restocked boolean not null default false,
  unit_cost numeric(16,4),
  foreign key (business_id, refund_id) references public.refunds(business_id, id) on delete cascade,
  foreign key (business_id, sale_item_id) references public.sale_items(business_id, id)
);
create index on public.refund_items (refund_id);
create index on public.refund_items (sale_item_id);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  transaction_id uuid not null unique,
  expense_date date not null,
  category text not null check (category in ('Transport','Rent','Electricity','Staff','Advertising','Delivery',
    'Supplies','Internet','Maintenance','Bad debt','Other')),
  description text check (length(description) <= 300),
  amount numeric(14,2) not null check (amount > 0),
  receipt_document_id uuid,
  voided boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (business_id, transaction_id) references public.transactions(business_id, id)
);
create index on public.expenses (business_id, expense_date) where not voided;

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  transaction_id uuid not null unique,
  supplier_id uuid,
  purchase_date date not null,
  total numeric(14,2) not null check (total >= 0),
  amount_paid numeric(14,2) not null default 0 check (amount_paid >= 0),
  outstanding numeric(14,2) generated always as (total - amount_paid) stored,
  voided boolean not null default false,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  check (amount_paid <= total),
  check (supplier_id is not null or amount_paid = total),
  foreign key (business_id, transaction_id) references public.transactions(business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers(business_id, id)
);
create index on public.purchases (business_id, supplier_id);
create index on public.purchases (business_id, purchase_date) where not voided;

create table public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  purchase_id uuid not null,
  product_id uuid not null,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_cost numeric(16,4) not null check (unit_cost >= 0),
  line_total numeric(14,2) not null check (line_total >= 0),
  foreign key (business_id, purchase_id) references public.purchases(business_id, id) on delete cascade,
  foreign key (business_id, product_id) references public.products(business_id, id)
);
create index on public.purchase_items (purchase_id);
create index on public.purchase_items (business_id, product_id);

-- The single cash ledger: every naira in or out is exactly one row here.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  transaction_id uuid not null,
  direction text not null check (direction in ('in','out')),
  purpose text not null check (purpose in ('sale','expense','purchase','refund','other_income')),
  sale_id uuid,
  purchase_id uuid,
  customer_id uuid,
  supplier_id uuid,
  amount numeric(14,2) not null check (amount > 0),
  method text not null default 'Cash' check (method in ('Cash','Bank transfer','POS','Card','Mobile money','Other')),
  paid_on date not null,
  note text check (length(note) <= 500),
  voided boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (business_id, transaction_id) references public.transactions(business_id, id),
  foreign key (business_id, sale_id) references public.sales(business_id, id),
  foreign key (business_id, purchase_id) references public.purchases(business_id, id),
  foreign key (business_id, customer_id) references public.customers(business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers(business_id, id)
);
create index on public.payments (business_id, paid_on) where not voided;
create index on public.payments (sale_id);
create index on public.payments (purchase_id);
create index on public.payments (transaction_id);

create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null,
  transaction_id uuid,
  kind text not null check (kind in ('opening','purchase','sale','return','adjustment','reversal')),
  reverses_id uuid references public.inventory_movements(id),
  qty_delta numeric(14,3) not null check (qty_delta <> 0),
  unit_cost numeric(16,4),
  qty_after numeric(14,3) not null,
  avg_cost_after numeric(16,4),
  reason text check (length(reason) <= 300),
  moved_on date not null,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check (kind <> 'adjustment' or length(trim(reason)) > 0),
  foreign key (business_id, product_id) references public.products(business_id, id),
  foreign key (business_id, transaction_id) references public.transactions(business_id, id)
);
create unique index on public.inventory_movements (reverses_id) where reverses_id is not null;
create index on public.inventory_movements (business_id, product_id, seq desc);
create index on public.inventory_movements (transaction_id);

-- ---------------------------------------------------------------- quotations and invoices
create table public.document_counters (
  business_id uuid not null references public.businesses(id) on delete cascade,
  kind text not null,
  year int not null,
  last_no int not null default 0,
  primary key (business_id, kind, year)
);

create table public.quotations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  number text not null,
  status text not null default 'draft' check (status in ('draft','sent','accepted','rejected','expired','converted')),
  customer_id uuid,
  customer_name text not null check (length(trim(customer_name)) between 1 and 120),
  customer_contact text check (length(customer_contact) <= 200),
  issue_date date not null,
  expiry_date date not null,
  subtotal numeric(14,2) not null,
  discount numeric(14,2) not null default 0,
  charges numeric(14,2) not null default 0,
  charges_label text check (length(charges_label) <= 60),
  tax_rate numeric(5,2) not null default 0 check (tax_rate between 0 and 100),
  tax numeric(14,2) not null default 0,
  total numeric(14,2) not null,
  notes text check (length(notes) <= 2000),
  terms text check (length(terms) <= 3000),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, number),
  check (expiry_date >= issue_date),
  check (total = subtotal - discount + charges + tax),
  foreign key (business_id, customer_id) references public.customers(business_id, id)
);
create index on public.quotations (business_id, created_at desc);

create table public.quotation_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  quotation_id uuid not null,
  product_id uuid,
  position int not null,
  description text not null check (length(trim(description)) between 1 and 300),
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  line_total numeric(14,2) not null check (line_total >= 0),
  foreign key (business_id, quotation_id) references public.quotations(business_id, id) on delete cascade,
  foreign key (business_id, product_id) references public.products(business_id, id)
);
create index on public.quotation_items (quotation_id);

-- An invoice is a document over a sale. Paid and outstanding figures always come from the sale.
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  number text not null,
  status text not null default 'draft' check (status in ('draft','issued','void')),
  quotation_id uuid,
  sale_id uuid,
  created_sale boolean not null default false,    -- true when issuing this invoice recorded the sale
  customer_id uuid,
  customer_name text not null check (length(trim(customer_name)) between 1 and 120),
  customer_contact text check (length(customer_contact) <= 200),
  issue_date date not null,
  due_date date not null,
  subtotal numeric(14,2) not null,
  discount numeric(14,2) not null default 0,
  charges numeric(14,2) not null default 0,
  charges_label text check (length(charges_label) <= 60),
  tax_rate numeric(5,2) not null default 0 check (tax_rate between 0 and 100),
  tax numeric(14,2) not null default 0,
  total numeric(14,2) not null,
  notes text check (length(notes) <= 2000),
  terms text check (length(terms) <= 3000),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, number),
  check (due_date >= issue_date),
  check (total = subtotal - discount + charges + tax),
  check (status <> 'issued' or sale_id is not null),
  foreign key (business_id, quotation_id) references public.quotations(business_id, id),
  foreign key (business_id, sale_id) references public.sales(business_id, id),
  foreign key (business_id, customer_id) references public.customers(business_id, id)
);
create unique index on public.invoices (sale_id) where status <> 'void' and sale_id is not null;
create unique index on public.invoices (quotation_id) where status <> 'void' and quotation_id is not null;
create index on public.invoices (business_id, created_at desc);

create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  invoice_id uuid not null,
  product_id uuid,
  position int not null,
  description text not null check (length(trim(description)) between 1 and 300),
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  line_total numeric(14,2) not null check (line_total >= 0),
  foreign key (business_id, invoice_id) references public.invoices(business_id, id) on delete cascade,
  foreign key (business_id, product_id) references public.products(business_id, id)
);
create index on public.invoice_items (invoice_id);

-- ---------------------------------------------------------------- capture
create table public.uploaded_documents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('notebook','receipt','note')),
  storage_path text,                               -- null for typed or spoken notes
  file_name text check (length(file_name) <= 255),
  mime_type text,
  size_bytes int,
  sha256 text,
  raw_text text,                                   -- transcription, or the note itself
  status text not null default 'uploaded' check (status in ('uploaded','processing','review','done','failed')),
  error text,
  provider text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);
create unique index on public.uploaded_documents (business_id, sha256) where sha256 is not null;
create index on public.uploaded_documents (business_id, created_at desc);
alter table public.expenses add foreign key (business_id, receipt_document_id)
  references public.uploaded_documents(business_id, id);

create table public.document_extractions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  document_id uuid not null,
  position int not null,
  kind text not null check (kind in ('sale','expense','customer_payment','debt','stock_purchase','other_income','unknown')),
  data jsonb not null,                             -- exactly what was read; unknown values are null
  confidence numeric(4,3) not null default 0 check (confidence between 0 and 1),
  status text not null default 'pending' check (status in ('pending','confirmed','rejected')),
  confirmed_data jsonb,
  transaction_id uuid,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check (status <> 'confirmed' or transaction_id is not null),
  foreign key (business_id, document_id) references public.uploaded_documents(business_id, id) on delete cascade,
  foreign key (business_id, transaction_id) references public.transactions(business_id, id)
);
create index on public.document_extractions (document_id);
create index on public.document_extractions (business_id, status);

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  file_name text not null check (length(file_name) <= 255),
  file_sha256 text,
  total_rows int not null default 0,
  imported_rows int not null default 0,
  duplicate_rows int not null default 0,
  failed_rows int not null default 0,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (business_id, id)
);
create index on public.import_batches (business_id, created_at desc);

create table public.import_rows (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  batch_id uuid not null,
  row_number int not null,
  kind text,
  data jsonb not null,
  fingerprint text not null,
  status text not null check (status in ('imported','duplicate','failed')),
  error text,
  transaction_id uuid references public.transactions(id),
  created_at timestamptz not null default now(),
  foreign key (business_id, batch_id) references public.import_batches(business_id, id) on delete cascade
);
create index on public.import_rows (batch_id, row_number);
create unique index on public.import_rows (business_id, fingerprint) where status = 'imported';

-- ---------------------------------------------------------------- intelligence, alerts, goals
create table public.ai_interactions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid references public.profiles(id),
  kind text not null check (kind in ('question','extraction')),
  question text check (length(question) <= 1000),
  intent text,
  answer text,
  facts jsonb,
  provider text,
  model text,
  input_tokens int,
  output_tokens int,
  ok boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.ai_interactions (business_id, created_at desc);
create index on public.ai_interactions (created_at);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  rule text not null,
  dedupe_key text not null,
  severity text not null default 'info' check (severity in ('info','warning','critical')),
  title text not null,
  body text not null,
  href text,
  magnitude numeric not null default 0,
  read_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, dedupe_key)
);
create index on public.notifications (business_id, created_at desc);

create table public.business_goals (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  metric text not null check (metric in ('sales','expenses','gross_profit','cash_received')),
  target numeric(14,2) not null check (target > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, month, metric)
);

-- ---------------------------------------------------------------- plans and platform
create table public.plans (
  code text primary key,
  name text not null,
  description text not null default '',
  price_kobo int not null default 0 check (price_kobo >= 0),
  paystack_plan_code text,
  limits jsonb not null default '{}',    -- {"scans":10,"questions":20}; missing or null = unlimited
  sort int not null default 0,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null unique references public.businesses(id) on delete cascade,
  plan_code text not null references public.plans(code),
  status text not null check (status in ('active','past_due','cancelled','expired')),
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  paystack_customer_code text,
  paystack_subscription_code text unique,
  paystack_email_token text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete set null,
  reference text not null unique,
  plan_code text references public.plans(code),
  amount_kobo int not null,
  status text not null check (status in ('success','failed')),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.webhook_events (
  id text primary key,
  event text not null,
  payload jsonb not null,
  processed_at timestamptz not null default now()
);

create table public.usage_counters (
  business_id uuid not null references public.businesses(id) on delete cascade,
  metric text not null,
  period date not null,
  used int not null default 0,
  primary key (business_id, metric, period)
);

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete set null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null check (length(trim(subject)) between 1 and 160),
  message text not null check (length(trim(message)) between 1 and 4000),
  status text not null default 'open' check (status in ('open','answered','closed')),
  reply text check (length(reply) <= 4000),
  replied_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.system_errors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  area text not null,
  message text not null,
  detail text,
  created_at timestamptz not null default now()
);
create index on public.system_errors (created_at desc);

create table public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete cascade,   -- null = platform action
  user_id uuid,
  action text not null,
  entity text not null,
  entity_id uuid,
  before jsonb,
  after jsonb,
  reason text,
  created_at timestamptz not null default now()
);
create index on public.audit_logs (business_id, created_at desc);
create index on public.audit_logs (entity_id);

create table private.rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  hits int not null default 0
);

insert into public.plans (code, name, description, price_kobo, limits, sort) values
  ('free','Free','Record sales, expenses, customers and stock. Export any time.',0,'{"scans":10,"questions":20}',1),
  ('pro','Pro','More scanning and questions for a busy shop.',500000,'{"scans":150,"questions":300}',2),
  ('business','Business','Highest limits, with team features when they launch.',1200000,'{"scans":600,"questions":1500}',3);

insert into public.app_settings (key, value) values
  ('ai_provider','"auto"'), ('signups_open','true');

-- ======== 20260101000002_engine.sql ========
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

-- ======== 20260101000003_reports.sql ========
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

-- ======== 20260101000004_security.sql ========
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

-- ======== 20260101000005_repair_profiles.sql ========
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

commit;

-- Shows which setup files have been run. Changes nothing. Paste into the Supabase SQL Editor and press Run.
select file, case when done then 'Done' else 'NOT RUN YET' end as status from (values
  (1, '20260101000001_schema.sql',          to_regclass('public.app_settings') is not null),
  (2, '20260101000002_engine.sql',          to_regprocedure('public.void_invoice(uuid,uuid,text)') is not null),
  (3, '20260101000003_reports.sql',         to_regprocedure('public.get_transaction(uuid,uuid)') is not null),
  (4, '20260101000004_security.sql',        exists (select 1 from pg_trigger where tgname = 'on_auth_user_created')),
  (5, '20260101000005_repair_profiles.sql', coalesce((select pg_get_functiondef(to_regprocedure('public.create_business(jsonb)')) like '%from auth.users%'), false))
) as t(n, file, done) order by n;
