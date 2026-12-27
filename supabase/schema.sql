create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) >= 2),
  updated_at timestamptz not null default now()
);

create table if not exists public.scans (
  id uuid primary key default gen_random_uuid(),
  owner_uid uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  product_category text not null default 'packaged_food',
  status text not null default 'captured'
    check (status in ('captured', 'quality_check', 'reading_label', 'reconciling_evidence', 'action_needed')),
  current_panel text not null,
  image_path text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists scans_owner_created_idx
  on public.scans (owner_uid, created_at desc);

create table if not exists public.scan_events (
  id uuid primary key default gen_random_uuid(),
  scan_id uuid not null references public.scans(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  stage text not null
    check (stage in ('captured', 'quality_check', 'reading_label', 'reconciling_evidence', 'action_needed')),
  panel text,
  message text not null,
  created_at timestamptz not null default now()
);

create index if not exists scan_events_scan_created_idx
  on public.scan_events (scan_id, created_at);

create table if not exists public.shared_reports (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (char_length(code) = 6),
  owner_uid uuid not null references auth.users(id) on delete cascade,
  scan_id uuid not null references public.scans(id) on delete cascade,
  display_name text not null,
  panel text not null,
  status text not null,
  quality_status text not null,
  quality_issues text[] not null default '{}',
  ocr_status text not null,
  ocr_preview text not null default '',
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.scans enable row level security;
alter table public.scan_events enable row level security;
alter table public.shared_reports enable row level security;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.scans to authenticated;
grant select, insert on public.scan_events to authenticated;
grant select, insert on public.shared_reports to authenticated;

drop policy if exists "Users manage their own profile" on public.profiles;
create policy "Users manage their own profile"
  on public.profiles for all to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "Users read their own scans" on public.scans;
create policy "Users read their own scans"
  on public.scans for select to authenticated
  using (owner_uid = (select auth.uid()));

drop policy if exists "Users create their own scans" on public.scans;
create policy "Users create their own scans"
  on public.scans for insert to authenticated
  with check (owner_uid = (select auth.uid()));

drop policy if exists "Users update their own scans" on public.scans;
create policy "Users update their own scans"
  on public.scans for update to authenticated
  using (owner_uid = (select auth.uid()))
  with check (owner_uid = (select auth.uid()));

drop policy if exists "Users read their own scan events" on public.scan_events;
create policy "Users read their own scan events"
  on public.scan_events for select to authenticated
  using (owner_uid = (select auth.uid()));

drop policy if exists "Users create events for their own scans" on public.scan_events;
create policy "Users create events for their own scans"
  on public.scan_events for insert to authenticated
  with check (
    owner_uid = (select auth.uid())
    and exists (
      select 1 from public.scans
      where scans.id = scan_id and scans.owner_uid = (select auth.uid())
    )
  );

drop policy if exists "Users read their own shared reports" on public.shared_reports;
create policy "Users read their own shared reports"
  on public.shared_reports for select to authenticated
  using (owner_uid = (select auth.uid()));

drop policy if exists "Users create their own shared reports" on public.shared_reports;
create policy "Users create their own shared reports"
  on public.shared_reports for insert to authenticated
  with check (
    owner_uid = (select auth.uid())
    and exists (
      select 1 from public.scans
      where scans.id = scan_id and scans.owner_uid = (select auth.uid())
    )
  );

create or replace function public.get_shared_report(requested_code text)
returns table (
  id uuid,
  code text,
  panel text,
  status text,
  quality_status text,
  quality_issues text[],
  ocr_status text,
  ocr_preview text,
  display_name text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    reports.id,
    reports.code,
    reports.panel,
    reports.status,
    reports.quality_status,
    reports.quality_issues,
    reports.ocr_status,
    reports.ocr_preview,
    reports.display_name,
    reports.created_at
  from public.shared_reports as reports
  where reports.code = upper(btrim(requested_code))
    and auth.uid() is not null
  limit 1;
$$;

revoke all on function public.get_shared_report(text) from public, anon;
grant execute on function public.get_shared_report(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'scan-images',
  'scan-images',
  false,
  12582912,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users read their own scan images" on storage.objects;
create policy "Users read their own scan images"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'scan-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users upload their own scan images" on storage.objects;
create policy "Users upload their own scan images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'scan-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'scans'
    )
  then
    execute 'alter publication supabase_realtime add table public.scans';
  end if;
end;
$$;
