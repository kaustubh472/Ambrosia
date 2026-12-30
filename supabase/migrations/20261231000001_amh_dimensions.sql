-- Plot dimensions (manual overrides + estimates) shared across devices.
create table if not exists public.amh_dimensions (
  plot_id text primary key,
  dim_a_ft numeric not null,
  dim_b_ft numeric not null,
  source text not null default 'manual',
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
create or replace function public.amh_is_dimension_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.amh_staff
    where user_id = auth.uid() and role = 'admin' and active
  )
$$;
alter table public.amh_dimensions enable row level security;
drop policy if exists "staff read dimensions" on public.amh_dimensions;
create policy "staff read dimensions" on public.amh_dimensions for select to authenticated using (true);
drop policy if exists "admin insert dimensions" on public.amh_dimensions;
create policy "admin insert dimensions" on public.amh_dimensions for insert to authenticated with check (public.amh_is_dimension_manager());
drop policy if exists "admin update dimensions" on public.amh_dimensions;
create policy "admin update dimensions" on public.amh_dimensions for update to authenticated using (public.amh_is_dimension_manager());
grant select on public.amh_dimensions to anon, authenticated;
grant insert, update on public.amh_dimensions to authenticated;
