-- ============================================================
-- My Money Agent — database schema (Supabase / Postgres)
-- Every table is private per user via Row Level Security.
-- Safe to run more than once.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- Users (profile on top of auth.users) ----------
create table if not exists public.profiles (
  id               uuid primary key references auth.users(id) on delete cascade,
  display_name     text,
  currency         text not null default 'EUR' check (char_length(currency) = 3),
  locale           text not null default 'it-IT',
  opening_balance  numeric(14,2) not null default 0,   -- cash you had before tracking started
  opening_savings  numeric(14,2) not null default 0,   -- savings you had before tracking started
  ai_model         text not null default 'claude-haiku-5-5',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ---------- Expense categories & income sources ----------
create table if not exists public.categories (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 60),
  kind       text not null default 'expense' check (kind in ('expense','income')),
  color      text,
  sort_order int  not null default 100,
  created_at timestamptz not null default now(),
  unique (user_id, kind, name)
);

create table if not exists public.income_sources (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

-- ---------- Data sources (manual, CSV, future bank APIs) ----------
create table if not exists public.data_sources (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind         text not null check (kind in ('manual','ai','csv','bank_statement','bank_api','recurring','legacy_import')),
  name         text not null,
  status       text not null default 'active' check (status in ('active','disconnected','error')),
  meta         jsonb not null default '{}'::jsonb,
  last_sync_at timestamptz,
  created_at   timestamptz not null default now()
);

create table if not exists public.import_batches (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  source_id    uuid references public.data_sources(id) on delete set null,
  file_name    text,
  row_count    int not null default 0,
  created_at   timestamptz not null default now()
);

-- ---------- Recurring transactions ----------
create table if not exists public.recurring_transactions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  description    text not null check (char_length(description) between 1 and 200),
  amount         numeric(14,2) not null check (amount > 0),
  type           text not null check (type in ('income','expense','savings_deposit','savings_withdrawal')),
  category_id    uuid references public.categories(id) on delete set null,
  income_source_id uuid references public.income_sources(id) on delete set null,
  payment_method text,
  frequency      text not null check (frequency in ('daily','weekly','monthly','yearly')),
  next_date      date not null,
  end_date       date,
  active         boolean not null default true,
  created_at     timestamptz not null default now()
);

-- ---------- Transactions ----------
-- type:
--   income / expense              → money in / out of your available balance
--   savings_deposit / _withdrawal → moving money between available balance and savings
create table if not exists public.transactions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  occurred_at      timestamptz not null default now(),
  description      text not null check (char_length(description) between 1 and 200),
  amount           numeric(14,2) not null check (amount > 0 and amount < 1e11),
  type             text not null check (type in ('income','expense','savings_deposit','savings_withdrawal')),
  category_id      uuid references public.categories(id) on delete set null,
  income_source_id uuid references public.income_sources(id) on delete set null,
  payment_method   text check (payment_method is null or char_length(payment_method) <= 40),
  notes            text check (notes is null or char_length(notes) <= 1000),
  source           text not null default 'manual' check (source in ('manual','ai','csv','bank_statement','bank_api','recurring','legacy_import')),
  recurring_id     uuid references public.recurring_transactions(id) on delete set null,
  import_batch_id  uuid references public.import_batches(id) on delete cascade,
  external_id      text,          -- id from a bank / legacy app, for de-duplication
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists transactions_user_time on public.transactions (user_id, occurred_at desc);
create unique index if not exists transactions_user_external on public.transactions (user_id, external_id);  -- NULLs never conflict

-- ---------- Investments ----------
-- tracking = 'units'  → stocks, ETFs, crypto, gold: buys/sells with quantity × price
-- tracking = 'value'  → real estate, funds without units: deposits/withdrawals + a manual valuation
create table if not exists public.investments (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 100),
  asset_type       text not null check (asset_type in ('stock','etf','crypto','gold','real_estate','other')),
  symbol           text,
  tracking         text not null default 'units' check (tracking in ('units','value')),
  current_price    numeric(20,8),           -- per unit (units) — null until you enter one
  current_value    numeric(14,2),           -- total (value tracking)
  price_source     text not null default 'manual' check (price_source in ('manual','api')),
  price_updated_at timestamptz,
  notes            text,
  archived         boolean not null default false,
  created_at       timestamptz not null default now()
);

create table if not exists public.investment_transactions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  investment_id uuid not null references public.investments(id) on delete cascade,
  kind          text not null check (kind in ('buy','sell','deposit','withdrawal')),
  occurred_at   timestamptz not null default now(),
  quantity      numeric(24,8) check (quantity is null or quantity > 0),
  price         numeric(20,8) check (price is null or price >= 0),
  amount        numeric(14,2) not null check (amount >= 0),   -- cash moved, excluding fees
  fees          numeric(14,2) not null default 0 check (fees >= 0),
  affects_balance boolean not null default true,               -- paid from / returned to your available balance
  notes         text,
  created_at    timestamptz not null default now()
);
create index if not exists inv_tx_user on public.investment_transactions (user_id, investment_id, occurred_at);

create table if not exists public.investment_prices (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  investment_id uuid not null references public.investments(id) on delete cascade,
  price         numeric(20,8),
  value         numeric(14,2),
  source        text not null default 'manual' check (source in ('manual','api')),
  recorded_at   timestamptz not null default now()
);

-- ---------- Budgets & goals ----------
-- month null = default for every month; a row with a month overrides the default for that month
create table if not exists public.budgets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('category','spending_limit','income_target','savings_target','investment_target')),
  category_id uuid references public.categories(id) on delete cascade,
  month       date check (month is null or extract(day from month) = 1),
  amount      numeric(14,2) not null check (amount >= 0),
  created_at  timestamptz not null default now(),
  check ((kind = 'category') = (category_id is not null))
);
create unique index if not exists budgets_unique on public.budgets
  (user_id, kind, coalesce(category_id,'00000000-0000-0000-0000-000000000000'::uuid), coalesce(month,'1900-01-01'::date));

create table if not exists public.financial_goals (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 100),
  target_amount numeric(14,2) not null check (target_amount > 0),
  saved_amount  numeric(14,2) not null default 0 check (saved_amount >= 0),
  target_date   date,
  created_at    timestamptz not null default now()
);

-- ============================================================
-- Row Level Security: every user sees and changes only their own rows
-- ============================================================
do $$
declare t text;
begin
  foreach t in array array['categories','income_sources','data_sources','import_batches','recurring_transactions',
    'transactions','investments','investment_transactions','investment_prices','budgets','financial_goals']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated
                    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

alter table public.profiles enable row level security;
drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for all to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Linked rows must belong to the same user (stops pointing at someone else's category/investment)
create or replace function public.check_owner() returns trigger language plpgsql security invoker as $$
begin
  -- nested IFs: PL/pgSQL must not touch NEW.investment_id on tables that don't have it
  if tg_table_name in ('transactions','recurring_transactions','budgets') then
    if new.category_id is not null then
      if not exists (select 1 from public.categories c where c.id = new.category_id and c.user_id = new.user_id) then
        raise exception 'category does not belong to user';
      end if;
    end if;
  elsif tg_table_name in ('investment_transactions','investment_prices') then
    if not exists (select 1 from public.investments i where i.id = new.investment_id and i.user_id = new.user_id) then
      raise exception 'investment does not belong to user';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists owner_tx on public.transactions;
create trigger owner_tx before insert or update on public.transactions for each row execute function public.check_owner();
drop trigger if exists owner_rec on public.recurring_transactions;
create trigger owner_rec before insert or update on public.recurring_transactions for each row execute function public.check_owner();
drop trigger if exists owner_bud on public.budgets;
create trigger owner_bud before insert or update on public.budgets for each row execute function public.check_owner();
drop trigger if exists owner_itx on public.investment_transactions;
create trigger owner_itx before insert or update on public.investment_transactions for each row execute function public.check_owner();
drop trigger if exists owner_ip on public.investment_prices;
create trigger owner_ip before insert or update on public.investment_prices for each row execute function public.check_owner();

-- updated_at
create or replace function public.touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists touch_tx on public.transactions;
create trigger touch_tx before update on public.transactions for each row execute function public.touch();
drop trigger if exists touch_pr on public.profiles;
create trigger touch_pr before update on public.profiles for each row execute function public.touch();

-- ============================================================
-- New user: profile + the standard categories
-- ============================================================
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name) values (new.id, split_part(new.email,'@',1))
    on conflict (id) do nothing;
  insert into public.categories (user_id, name, kind, sort_order, color)
  select new.id, c.name, 'expense', c.ord, c.color from (values
    ('Food and groceries',1,'#16a34a'),('Restaurants',2,'#f97316'),('Shopping',3,'#db2777'),
    ('Transportation',4,'#0ea5e9'),('Fuel',5,'#64748b'),('Bills and utilities',6,'#eab308'),
    ('Rent',7,'#7c3aed'),('Subscriptions',8,'#06b6d4'),('Entertainment',9,'#ef4444'),
    ('Travel',10,'#14b8a6'),('Business expenses',11,'#2563eb'),('Other expenses',12,'#a3a3a3')
  ) as c(name,ord,color)
  on conflict do nothing;
  insert into public.categories (user_id, name, kind, sort_order, color)
  select new.id, c.name, 'income', c.ord, c.color from (values
    ('Salary',1,'#16a34a'),('Business / online store',2,'#2563eb'),('Freelance',3,'#7c3aed'),
    ('Investments income',4,'#0ea5e9'),('Refunds',5,'#eab308'),('Other income',6,'#a3a3a3')
  ) as c(name,ord,color)
  on conflict do nothing;
  insert into public.data_sources (user_id, kind, name) values
    (new.id,'manual','Manual entry'),(new.id,'ai','AI assistant'),(new.id,'csv','CSV import');
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ============================================================
-- Recurring transactions: create every due occurrence (runs as the calling user, RLS applies)
-- ============================================================
create or replace function public.process_recurring() returns int
language plpgsql security invoker set search_path = public as $$
declare r record; n int := 0; d date;
begin
  for r in select * from public.recurring_transactions
           where user_id = auth.uid() and active and next_date <= current_date for update
  loop
    d := r.next_date;
    while d <= current_date and (r.end_date is null or d <= r.end_date) and n < 500 loop
      insert into public.transactions (user_id, occurred_at, description, amount, type, category_id,
             income_source_id, payment_method, source, recurring_id, external_id)
      values (r.user_id, d::timestamptz + interval '9 hours', r.description, r.amount, r.type, r.category_id,
             r.income_source_id, r.payment_method, 'recurring', r.id, 'rec:' || r.id || ':' || d)
      on conflict do nothing;
      n := n + 1;
      d := case r.frequency when 'daily' then d + 1 when 'weekly' then d + 7
                            when 'monthly' then (d + interval '1 month')::date else (d + interval '1 year')::date end;
    end loop;
    update public.recurring_transactions set next_date = d,
           active = (r.end_date is null or d <= r.end_date) where id = r.id;
  end loop;
  return n;
end $$;
grant execute on function public.process_recurring() to authenticated;

-- ============================================================
-- API access: signed-in users may use these tables (RLS above still limits them to their own rows)
-- ============================================================
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on
  public.profiles, public.categories, public.income_sources, public.data_sources, public.import_batches,
  public.recurring_transactions, public.transactions, public.investments, public.investment_transactions,
  public.investment_prices, public.budgets, public.financial_goals
to authenticated;
revoke all on
  public.profiles, public.categories, public.income_sources, public.data_sources, public.import_batches,
  public.recurring_transactions, public.transactions, public.investments, public.investment_transactions,
  public.investment_prices, public.budgets, public.financial_goals
from anon;
