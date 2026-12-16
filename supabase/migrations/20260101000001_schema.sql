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
