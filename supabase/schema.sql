-- HackRadar accounts: one row per person with everything they saved (statuses, dates they
-- added, their project, copies of the events they track). Run this once in the Supabase SQL editor.
create table if not exists public.user_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint user_data_size check (pg_column_size(data) < 1000000)
);

alter table public.user_data enable row level security;

-- Each person reads and writes only their own row.
drop policy if exists "own row: read" on public.user_data;
create policy "own row: read" on public.user_data for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "own row: add" on public.user_data;
create policy "own row: add" on public.user_data for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "own row: change" on public.user_data;
create policy "own row: change" on public.user_data for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "own row: delete" on public.user_data;
create policy "own row: delete" on public.user_data for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.user_data from anon;
grant select, insert, update, delete on public.user_data to authenticated;
