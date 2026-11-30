-- Migration 007: every entry keeps its value in EUR, USDT and BDT at the rate of its own day,
-- so dashboard totals in those currencies never change when exchange rates move.
alter table public.transactions add column if not exists fx jsonb;

-- Allow USDT (4 letters) as a currency for profiles and the "Show in" choice.
do $$
declare c record;
begin
  for c in select conrelid::regclass::text as tbl, conname from pg_constraint
           where contype = 'c' and conrelid in ('public.profiles'::regclass, 'public.workspaces'::regclass)
             and pg_get_constraintdef(oid) ilike '%currency%'
  loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
  end loop;
end $$;
alter table public.profiles   add constraint profiles_currency_check   check (currency ~ '^[A-Z]{3,4}$');
alter table public.workspaces add constraint workspaces_currency_check check (currency ~ '^[A-Z]{3,4}$');
