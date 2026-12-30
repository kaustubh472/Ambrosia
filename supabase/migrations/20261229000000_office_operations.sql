-- Office operations: plot details, receipt storage, realtime availability.

alter table public.amh_plots
  add column if not exists facing text check (facing is null or facing in ('north','south','east','west')),
  add column if not exists road_width_ft numeric(6,2) check (road_width_ft is null or (road_width_ft > 0 and road_width_ft < 10000)),
  add column if not exists corner boolean,
  add column if not exists park_facing boolean;

alter table public.amh_bookings
  add column if not exists receipt_path text;

-- Admin helper used by policies. Security definer avoids recursive RLS when a policy on
-- amh_staff needs to check roles in amh_staff.
create function public.amh_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.amh_staff where user_id = (select auth.uid()) and role = 'admin' and active)
$$;

revoke execute on function public.amh_is_admin() from public, anon;
grant execute on function public.amh_is_admin() to authenticated;

-- Admins review every staff account; the existing profile policy keeps salespeople limited to their own row.
create policy amh_admin_staff on public.amh_staff for select to authenticated using (public.amh_is_admin());

-- Private receipt bucket. Storage only exists in the office stack, so keep plain-SQL tooling portable.
do $$ begin
  if to_regnamespace('storage') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('receipts', 'receipts', false, 10485760, array['image/jpeg','image/png','image/webp'])
    on conflict (id) do update
      set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    drop policy if exists amh_staff_store_receipts on storage.objects;
    execute $policy$create policy amh_staff_store_receipts on storage.objects for insert to authenticated with check (
      bucket_id = 'receipts'
      and exists (select 1 from public.amh_staff where user_id = (select auth.uid()) and active)
      and (storage.foldername(name))[1] = auth.uid()::text
    )$policy$;
    drop policy if exists amh_staff_read_receipts on storage.objects;
    execute $policy$create policy amh_staff_read_receipts on storage.objects for select to authenticated using (
      bucket_id = 'receipts'
      and exists (
        select 1 from public.amh_staff reader
        where reader.user_id = (select auth.uid()) and reader.active
          and (reader.role = 'admin' or (storage.foldername(name))[1] = auth.uid()::text)
      )
    )$policy$;
  end if;
end $$;

-- Publish inventory availability only; customer and payment records stay off Realtime.
do $$ begin
  alter publication supabase_realtime add table public.amh_plots;
exception when duplicate_object then null; when undefined_object then null; when undefined_table then null;
end $$;

-- pgcrypto supplies the password hash used by staff creation in the office stack.
do $$ begin
  create extension if not exists pgcrypto with schema extensions;
exception when others then null;
end $$;