-- Migration 003: share a profile read-only with partners (by email).
create table if not exists public.workspace_members (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  email        text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role         text not null default 'viewer' check (role in ('viewer')),
  created_at   timestamptz not null default now(),
  unique (workspace_id, email)
);
alter table public.workspace_members enable row level security;
grant select, insert, update, delete on public.workspace_members to authenticated;
revoke all on public.workspace_members from anon;

-- Is the signed-in user (by verified email) a viewer of this profile?
create or replace function public.is_ws_viewer(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workspace_members m
                 where m.workspace_id = ws and m.email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
-- Has this owner shared any profile with the signed-in user? (lets viewers read category names)
create or replace function public.shares_with_me(owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workspace_members m
                 where m.owner_id = owner and m.email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
grant execute on function public.is_ws_viewer(uuid), public.shares_with_me(uuid) to authenticated;

-- Members: the owner manages invitations for their own profiles; a viewer can see their own invitations
drop policy if exists "owner manages" on public.workspace_members;
create policy "owner manages" on public.workspace_members for all to authenticated
  using (owner_id = (select auth.uid()) and exists (select 1 from public.workspaces w where w.id = workspace_id and w.user_id = (select auth.uid())))
  with check (owner_id = (select auth.uid()) and exists (select 1 from public.workspaces w where w.id = workspace_id and w.user_id = (select auth.uid())));
drop policy if exists "viewer sees own" on public.workspace_members;
create policy "viewer sees own" on public.workspace_members for select to authenticated
  using (email = lower(coalesce((select auth.jwt() ->> 'email'), '')));

-- Read-only access for viewers (owners keep their existing full-access policies)
drop policy if exists "shared read" on public.workspaces;
create policy "shared read" on public.workspaces for select to authenticated using (public.is_ws_viewer(id));
do $$ declare t text; begin
  foreach t in array array['transactions','recurring_transactions','investments','budgets','financial_goals'] loop
    execute format('drop policy if exists "shared read" on public.%I', t);
    execute format('create policy "shared read" on public.%I for select to authenticated using (public.is_ws_viewer(workspace_id))', t);
  end loop;
  foreach t in array array['investment_transactions','investment_prices'] loop
    execute format('drop policy if exists "shared read" on public.%I', t);
    execute format('create policy "shared read" on public.%I for select to authenticated using (exists (select 1 from public.investments i where i.id = investment_id and public.is_ws_viewer(i.workspace_id)))', t);
  end loop;
  foreach t in array array['categories','income_sources'] loop
    execute format('drop policy if exists "shared read" on public.%I', t);
    execute format('create policy "shared read" on public.%I for select to authenticated using (public.shares_with_me(user_id))', t);
  end loop;
end $$;

select tablename, policyname, cmd from pg_policies where schemaname = 'public' and policyname in ('shared read','owner manages','viewer sees own') order by 1;
