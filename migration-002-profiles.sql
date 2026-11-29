-- Migration 002: profiles (personal + businesses). Each record belongs to one profile.
create table if not exists public.workspaces (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 60),
  kind            text not null default 'business' check (kind in ('personal','business')),
  color           text,
  opening_balance numeric(14,2) not null default 0,
  opening_savings numeric(14,2) not null default 0,
  sort_order      int not null default 100,
  created_at      timestamptz not null default now(),
  unique (user_id, name)
);
alter table public.workspaces enable row level security;
drop policy if exists "own rows" on public.workspaces;
create policy "own rows" on public.workspaces for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.workspaces to authenticated;
revoke all on public.workspaces from anon;

do $$ declare t text; begin
  foreach t in array array['transactions','recurring_transactions','investments','budgets','financial_goals','import_batches'] loop
    execute format('alter table public.%I add column if not exists workspace_id uuid references public.workspaces(id) on delete cascade', t);
    execute format('create index if not exists %I on public.%I (workspace_id)', t || '_ws', t);
  end loop;
end $$;

-- Existing users: Personal (keeps their opening balances) + 3 businesses
insert into public.workspaces (user_id, name, kind, opening_balance, opening_savings, sort_order, color)
select u.id, 'Personal', 'personal', coalesce(p.opening_balance,0), coalesce(p.opening_savings,0), 0, '#00a862'
from auth.users u left join public.profiles p on p.id = u.id
on conflict (user_id, name) do nothing;
insert into public.workspaces (user_id, name, kind, sort_order, color)
select u.id, b.name, 'business', b.ord, b.color from auth.users u
cross join (values ('Business 1',1,'#2563eb'),('Business 2',2,'#f97316'),('Business 3',3,'#7c3aed')) as b(name,ord,color)
on conflict (user_id, name) do nothing;

do $$ declare t text; begin
  foreach t in array array['transactions','recurring_transactions','investments','budgets','financial_goals','import_batches'] loop
    execute format('update public.%I x set workspace_id = w.id from public.workspaces w
                    where x.workspace_id is null and w.user_id = x.user_id and w.kind = ''personal''', t);
  end loop;
end $$;

-- Fill in the Personal profile when none is given, and check the profile belongs to the user
create or replace function public.set_workspace() returns trigger language plpgsql security invoker as $$
begin
  if new.workspace_id is null then
    select id into new.workspace_id from public.workspaces
      where user_id = new.user_id order by (kind = 'personal') desc, sort_order, created_at limit 1;
  elsif not exists (select 1 from public.workspaces w where w.id = new.workspace_id and w.user_id = new.user_id) then
    raise exception 'profile does not belong to user';
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['transactions','recurring_transactions','investments','budgets','financial_goals','import_batches'] loop
    execute format('drop trigger if exists ws_%s on public.%I', t, t);
    execute format('create trigger ws_%s before insert or update on public.%I for each row execute function public.set_workspace()', t, t);
  end loop;
end $$;

-- Budgets are unique per profile
drop index if exists public.budgets_unique;
create unique index budgets_unique on public.budgets
  (user_id, coalesce(workspace_id,'00000000-0000-0000-0000-000000000000'::uuid), kind,
   coalesce(category_id,'00000000-0000-0000-0000-000000000000'::uuid), coalesce(month,'1900-01-01'::date));

-- Business categories (shared by all profiles)
insert into public.categories (user_id, name, kind, sort_order, color)
select u.id, c.name, 'expense', c.ord, c.color from auth.users u cross join (values
  ('Stock / inventory',20,'#0f766e'),('Advertising & marketing',21,'#be185d'),('Shipping',22,'#0369a1'),
  ('Software & tools',23,'#4f46e5'),('Platform & payment fees',24,'#b45309'),('Taxes',25,'#991b1b'),('Salaries & contractors',26,'#365314')
) as c(name,ord,color) on conflict do nothing;
insert into public.categories (user_id, name, kind, sort_order, color)
select u.id, 'Sales', 'income', 0, '#00a862' from auth.users u on conflict do nothing;

-- New users get a Personal profile
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name) values (new.id, split_part(new.email,'@',1)) on conflict (id) do nothing;
  insert into public.workspaces (user_id, name, kind, sort_order, color) values (new.id, 'Personal', 'personal', 0, '#00a862') on conflict do nothing;
  insert into public.categories (user_id, name, kind, sort_order, color)
  select new.id, c.name, 'expense', c.ord, c.color from (values
    ('Food and groceries',1,'#16a34a'),('Restaurants',2,'#f97316'),('Shopping',3,'#db2777'),
    ('Transportation',4,'#0ea5e9'),('Fuel',5,'#64748b'),('Bills and utilities',6,'#eab308'),
    ('Rent',7,'#7c3aed'),('Subscriptions',8,'#06b6d4'),('Entertainment',9,'#ef4444'),
    ('Travel',10,'#14b8a6'),('Business expenses',11,'#2563eb'),('Other expenses',12,'#a3a3a3'),
    ('Stock / inventory',20,'#0f766e'),('Advertising & marketing',21,'#be185d'),('Shipping',22,'#0369a1'),
    ('Software & tools',23,'#4f46e5'),('Platform & payment fees',24,'#b45309'),('Taxes',25,'#991b1b'),('Salaries & contractors',26,'#365314')
  ) as c(name,ord,color) on conflict do nothing;
  insert into public.categories (user_id, name, kind, sort_order, color)
  select new.id, c.name, 'income', c.ord, c.color from (values
    ('Sales',0,'#00a862'),('Salary',1,'#16a34a'),('Business / online store',2,'#2563eb'),('Freelance',3,'#7c3aed'),
    ('Investments income',4,'#0ea5e9'),('Refunds',5,'#eab308'),('Other income',6,'#a3a3a3')
  ) as c(name,ord,color) on conflict do nothing;
  insert into public.data_sources (user_id, kind, name) values
    (new.id,'manual','Manual entry'),(new.id,'ai','AI assistant'),(new.id,'csv','CSV import');
  return new;
end $$;

-- Recurring transactions keep their profile
create or replace function public.process_recurring() returns int
language plpgsql security invoker set search_path = public as $$
declare r record; n int := 0; d date;
begin
  for r in select * from public.recurring_transactions
           where user_id = auth.uid() and active and next_date <= current_date for update
  loop
    d := r.next_date;
    while d <= current_date and (r.end_date is null or d <= r.end_date) and n < 500 loop
      insert into public.transactions (user_id, workspace_id, occurred_at, description, amount, type, category_id,
             income_source_id, payment_method, source, recurring_id, external_id)
      values (r.user_id, r.workspace_id, d::timestamptz + interval '9 hours', r.description, r.amount, r.type, r.category_id,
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

select w.name, w.kind, (select count(*) from public.transactions t where t.workspace_id = w.id) as transactions
from public.workspaces w order by w.user_id, w.sort_order;
