-- Migration 008: choose which profiles count in the "All my profiles" total.
alter table public.workspaces add column if not exists in_total boolean not null default true;
