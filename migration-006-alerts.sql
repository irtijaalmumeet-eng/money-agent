-- Migration 006: email alerts when a budget limit is close or reached.
create table if not exists public.alert_settings (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  emails       text[] not null default '{}' check (cardinality(emails) <= 5),
  warn_pct     int not null default 80 check (warn_pct between 50 and 99),
  enabled      boolean not null default true,
  updated_at   timestamptz not null default now()
);
alter table public.alert_settings enable row level security;
drop policy if exists "own rows" on public.alert_settings;
create policy "own rows" on public.alert_settings for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.workspaces w where w.id = workspace_id and w.user_id = (select auth.uid())));
grant select, insert, update, delete on public.alert_settings to authenticated;
revoke all on public.alert_settings from anon;

-- One row per alert sent: stops the same warning being emailed twice in a month
create table if not exists public.alert_log (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  budget_id    uuid references public.budgets(id) on delete cascade,
  month        date not null,
  level        text not null check (level in ('warning','reached','test')),
  label        text,
  spent        numeric(14,2),
  limit_amount numeric(14,2),
  emails       text[] not null default '{}',
  status       text not null default 'pending' check (status in ('pending','sent','failed')),
  error        text,
  created_at   timestamptz not null default now()
);
create unique index if not exists alert_log_once on public.alert_log (budget_id, month, level) where level <> 'test';
alter table public.alert_log enable row level security;
drop policy if exists "own rows" on public.alert_log;
create policy "own rows" on public.alert_log for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update on public.alert_log to authenticated;
revoke all on public.alert_log from anon;

select 'alerts ready' as status;
