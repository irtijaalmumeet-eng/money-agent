-- Migration 004: partners inside a profile; an expense can be recorded on a partner's name.
create table if not exists public.partners (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 60),
  created_at   timestamptz not null default now(),
  unique (workspace_id, name)
);
alter table public.partners enable row level security;
drop policy if exists "own rows" on public.partners;
create policy "own rows" on public.partners for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "shared read" on public.partners;
create policy "shared read" on public.partners for select to authenticated using (public.is_ws_viewer(workspace_id));
grant select, insert, update, delete on public.partners to authenticated;
revoke all on public.partners from anon;

alter table public.transactions add column if not exists partner_id uuid references public.partners(id) on delete set null;
alter table public.recurring_transactions add column if not exists partner_id uuid references public.partners(id) on delete set null;
create index if not exists transactions_partner on public.transactions (partner_id);

-- The partner must belong to the same profile (runs after the profile is filled in: triggers fire in name order)
create or replace function public.check_partner() returns trigger language plpgsql security invoker as $$
begin
  if new.partner_id is not null then
    if not exists (select 1 from public.partners p where p.id = new.partner_id and p.workspace_id = new.workspace_id and p.user_id = new.user_id) then
      raise exception 'partner does not belong to this profile';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists zz_partner_tx on public.transactions;
create trigger zz_partner_tx before insert or update on public.transactions for each row execute function public.check_partner();
drop trigger if exists zz_partner_rec on public.recurring_transactions;
create trigger zz_partner_rec before insert or update on public.recurring_transactions for each row execute function public.check_partner();

create or replace function public.process_recurring() returns int
language plpgsql security invoker set search_path = public as $$
declare r record; n int := 0; d date;
begin
  for r in select * from public.recurring_transactions
           where user_id = auth.uid() and active and next_date <= current_date for update
  loop
    d := r.next_date;
    while d <= current_date and (r.end_date is null or d <= r.end_date) and n < 500 loop
      insert into public.transactions (user_id, workspace_id, partner_id, occurred_at, description, amount, type, category_id,
             income_source_id, payment_method, source, recurring_id, external_id)
      values (r.user_id, r.workspace_id, r.partner_id, d::timestamptz + interval '9 hours', r.description, r.amount, r.type, r.category_id,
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

select 'partners ready' as status, (select count(*) from information_schema.columns where table_name = 'transactions' and column_name = 'partner_id') as partner_column;
