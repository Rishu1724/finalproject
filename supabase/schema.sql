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
  ocr_text text not null default '',
  analysis_result jsonb,
  analysis_status text,
  review_status text not null default 'not_required',
  review_decision text,
  review_notes text not null default '',
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.scans
  add column if not exists ocr_text text not null default '',
  add column if not exists analysis_result jsonb,
  add column if not exists analysis_status text,
  add column if not exists review_status text not null default 'not_required',
  add column if not exists review_decision text,
  add column if not exists review_notes text not null default '',
  add column if not exists reviewed_at timestamptz;

alter table public.scans
  drop constraint if exists scans_review_decision_check,
  add constraint scans_review_decision_check
    check (
      review_decision is null
      or review_decision in (
        'confirmed_expired',
        'not_expired',
        'suspected_print_tampering',
        'unable_to_verify'
      )
    );

create index if not exists scans_owner_created_idx
  on public.scans (owner_uid, created_at desc);
create index if not exists scans_pending_review_idx
  on public.scans (owner_uid, review_status, created_at desc);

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
  code text not null unique,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  scan_id uuid not null references public.scans(id) on delete cascade,
  image_path text,
  display_name text not null,
  panel text not null,
  status text not null,
  quality_status text not null,
  quality_issues text[] not null default '{}',
  ocr_status text not null,
  ocr_preview text not null default '',
  ocr_text text not null default '',
  analysis_result jsonb,
  review_status text not null default 'not_required',
  review_decision text,
  review_notes text not null default '',
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.scan_pairings (
  id uuid primary key default gen_random_uuid(),
  owner_uid uuid not null references auth.users(id) on delete cascade,
  phone_uid uuid references auth.users(id) on delete cascade,
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{12}$'),
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.scan_pairings
  add column if not exists phone_uid uuid references auth.users(id) on delete cascade,
  alter column expires_at drop not null;

alter table public.shared_reports
  add column if not exists image_path text,
  add column if not exists pairing_id uuid
    references public.scan_pairings(id) on delete set null;

update public.shared_reports as reports
set image_path = scans.image_path
from public.scans as scans
where reports.scan_id = scans.id
  and reports.image_path is null;

create index if not exists scan_pairings_owner_expiry_idx
  on public.scan_pairings (owner_uid, expires_at desc);
update public.scan_pairings as pairings
set revoked_at = now()
where pairings.revoked_at is null
  and pairings.expires_at is not null
  and pairings.expires_at <= now();
update public.scan_pairings as pairings
set expires_at = null
where pairings.revoked_at is null
  and pairings.expires_at > now();
create unique index if not exists scan_pairings_one_active_laptop_idx
  on public.scan_pairings (owner_uid)
  where revoked_at is null;
create unique index if not exists scan_pairings_one_active_phone_idx
  on public.scan_pairings (phone_uid)
  where phone_uid is not null and revoked_at is null;
create index if not exists shared_reports_pairing_created_idx
  on public.shared_reports (pairing_id, created_at desc);

alter table public.shared_reports
  add column if not exists ocr_text text not null default '',
  add column if not exists analysis_result jsonb,
  add column if not exists review_status text not null default 'not_required',
  add column if not exists review_decision text,
  add column if not exists review_notes text not null default '',
  add column if not exists reviewed_at timestamptz;

alter table public.shared_reports
  drop constraint if exists shared_reports_review_decision_check,
  add constraint shared_reports_review_decision_check
    check (
      review_decision is null
      or review_decision in (
        'confirmed_expired',
        'not_expired',
        'suspected_print_tampering',
        'unable_to_verify'
      )
    );

update public.shared_reports as reports
set review_status = scans.review_status,
    review_decision = scans.review_decision,
    review_notes = scans.review_notes,
    reviewed_at = scans.reviewed_at
from public.scans as scans
where reports.scan_id = scans.id
  and reports.review_status = 'not_required'
  and scans.review_status in ('pending', 'in_progress', 'completed');

create or replace function public.sync_shared_report_review_from_scan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.shared_reports as reports
  set review_status = new.review_status,
      review_decision = new.review_decision,
      review_notes = new.review_notes,
      reviewed_at = new.reviewed_at
  where reports.scan_id = new.id;
  return new;
end;
$$;

drop trigger if exists sync_shared_report_review_from_scan on public.scans;
create trigger sync_shared_report_review_from_scan
after update of review_status, review_decision, review_notes, reviewed_at
on public.scans
for each row
execute function public.sync_shared_report_review_from_scan();

alter table public.shared_reports
  drop constraint if exists shared_reports_code_check,
  drop constraint if exists shared_reports_code_length_check,
  add constraint shared_reports_code_length_check
    check (char_length(code) in (6, 12));

alter table public.profiles enable row level security;
alter table public.scans enable row level security;
alter table public.scan_events enable row level security;
alter table public.shared_reports enable row level security;
alter table public.scan_pairings enable row level security;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.scans to authenticated;
grant select, insert on public.scan_events to authenticated;
grant select, insert on public.shared_reports to authenticated;
grant select on public.scan_pairings to authenticated;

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

drop policy if exists "Paired dashboards read linked reports" on public.shared_reports;
create policy "Paired dashboards read linked reports"
  on public.shared_reports for select to authenticated
  using (
    exists (
      select 1 from public.scan_pairings as pairings
      where pairings.id = shared_reports.pairing_id
        and pairings.owner_uid = (select auth.uid())
        and (pairings.expires_at is null or pairings.expires_at > now())
        and pairings.revoked_at is null
    )
  );

drop policy if exists "Users read their own scan pairings" on public.scan_pairings;
create policy "Users read their own scan pairings"
  on public.scan_pairings for select to authenticated
  using (owner_uid = (select auth.uid()));

drop policy if exists "Users create their own shared reports" on public.shared_reports;
create policy "Users create their own shared reports"
  on public.shared_reports for insert to authenticated
  with check (
    owner_uid = (select auth.uid())
    and exists (
      select 1 from public.scans
      where scans.id = shared_reports.scan_id and scans.owner_uid = (select auth.uid())
    )
    and (
      shared_reports.image_path is null
      or exists (
        select 1 from public.scans
        where scans.id = shared_reports.scan_id
          and scans.owner_uid = (select auth.uid())
          and scans.image_path = shared_reports.image_path
      )
    )
    and (
      pairing_id is null
      or exists (
        select 1 from public.scan_pairings as pairings
        where pairings.id = shared_reports.pairing_id
          and pairings.phone_uid = (select auth.uid())
          and (pairings.expires_at is null or pairings.expires_at > now())
          and pairings.revoked_at is null
      )
    )
  );

drop function if exists public.create_scan_pairing(text);
create function public.create_scan_pairing(requested_code text)
returns table (pairing_id uuid, pairing_code text, expires_at timestamptz, phone_connected boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_code text := upper(btrim(coalesce(requested_code, '')));
  existing_pairing public.scan_pairings%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required to pair devices.';
  end if;
  if normalized_code !~ '^[A-HJ-NP-Z2-9]{12}$' then
    raise exception 'Pairing codes must contain exactly 12 valid characters.';
  end if;

  update public.scan_pairings as pairings
  set revoked_at = now()
  where pairings.owner_uid = auth.uid()
    and pairings.revoked_at is null
    and pairings.expires_at is not null
    and pairings.expires_at <= now();

  select pairings.*
  into existing_pairing
  from public.scan_pairings as pairings
  where pairings.owner_uid = auth.uid()
    and pairings.revoked_at is null
    and (pairings.expires_at is null or pairings.expires_at > now())
  limit 1;

  if found then
    return query select
      existing_pairing.id,
      existing_pairing.code,
      existing_pairing.expires_at,
      existing_pairing.phone_uid is not null;
    return;
  end if;

  insert into public.scan_pairings (owner_uid, code, expires_at)
  values (auth.uid(), normalized_code, null)
  returning *
  into existing_pairing;

  return query select
    existing_pairing.id,
    existing_pairing.code,
    existing_pairing.expires_at,
    existing_pairing.phone_uid is not null;
end;
$$;

drop function if exists public.get_my_scan_pairing();
create function public.get_my_scan_pairing()
returns table (
  pairing_id uuid,
  pairing_code text,
  expires_at timestamptz,
  phone_connected boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select pairings.id, pairings.code, pairings.expires_at, pairings.phone_uid is not null
  from public.scan_pairings as pairings
  where pairings.owner_uid = auth.uid()
    and pairings.revoked_at is null
    and (pairings.expires_at is null or pairings.expires_at > now())
  limit 1;
$$;

drop function if exists public.connect_phone_to_scan_pairing(text);
create function public.connect_phone_to_scan_pairing(requested_code text)
returns table (pairing_id uuid, pairing_code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_pairing public.scan_pairings%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required to pair this phone.';
  end if;

  update public.scan_pairings as pairings
  set revoked_at = now()
  where pairings.phone_uid = auth.uid()
    and pairings.revoked_at is null
    and pairings.expires_at is not null
    and pairings.expires_at <= now();

  select pairings.*
  into target_pairing
  from public.scan_pairings as pairings
  where pairings.code = upper(btrim(requested_code))
    and pairings.owner_uid <> auth.uid()
    and pairings.revoked_at is null
    and (pairings.expires_at is null or pairings.expires_at > now())
  for update;

  if not found then
    raise exception 'The laptop pairing code is invalid, expired, or disconnected.';
  end if;
  if target_pairing.phone_uid is not null and target_pairing.phone_uid <> auth.uid() then
    raise exception 'This laptop is already permanently paired with another phone.';
  end if;
  if exists (
    select 1 from public.scan_pairings as pairings
    where pairings.phone_uid = auth.uid()
      and pairings.owner_uid <> target_pairing.owner_uid
      and pairings.revoked_at is null
  ) then
    raise exception 'This phone is already permanently paired with another laptop. Disconnect that pairing first.';
  end if;

  update public.scan_pairings as pairings
  set phone_uid = auth.uid()
  where pairings.id = target_pairing.id
  returning *
  into target_pairing;

  return query select
    target_pairing.id,
    target_pairing.code,
    target_pairing.expires_at;
end;
$$;

drop function if exists public.resolve_scan_pairing(text);
create function public.resolve_scan_pairing(requested_code text)
returns table (pairing_id uuid, expires_at timestamptz, phone_connected boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select pairings.id, pairings.expires_at, pairings.phone_uid is not null
  from public.scan_pairings as pairings
  where pairings.code = upper(btrim(requested_code))
    and (pairings.expires_at is null or pairings.expires_at > now())
    and pairings.revoked_at is null
    and (
      pairings.owner_uid = auth.uid()
      or pairings.phone_uid = auth.uid()
    )
  limit 1;
$$;

drop function if exists public.disconnect_phone_from_scan_pairing(text);
create function public.disconnect_phone_from_scan_pairing(requested_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication is required to disconnect this phone.';
  end if;

  update public.scan_pairings as pairings
  set revoked_at = now()
  where pairings.code = upper(btrim(requested_code))
    and pairings.phone_uid = auth.uid()
    and pairings.revoked_at is null;

  if not found then
    raise exception 'The active phone pairing was not found.';
  end if;
end;
$$;

drop function if exists public.revoke_scan_pairing(text);
create function public.revoke_scan_pairing(requested_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication is required to end a device pairing.';
  end if;

  update public.scan_pairings as pairings
  set revoked_at = now()
  where pairings.code = upper(btrim(requested_code))
    and pairings.owner_uid = auth.uid()
    and pairings.revoked_at is null;

  if not found then
    raise exception 'The active device pairing was not found.';
  end if;
end;
$$;

revoke all on function public.create_scan_pairing(text) from public, anon;
grant execute on function public.create_scan_pairing(text) to authenticated;
revoke all on function public.get_my_scan_pairing() from public, anon;
grant execute on function public.get_my_scan_pairing() to authenticated;
revoke all on function public.connect_phone_to_scan_pairing(text) from public, anon;
grant execute on function public.connect_phone_to_scan_pairing(text) to authenticated;
revoke all on function public.resolve_scan_pairing(text) from public, anon;
grant execute on function public.resolve_scan_pairing(text) to authenticated;
revoke all on function public.disconnect_phone_from_scan_pairing(text) from public, anon;
grant execute on function public.disconnect_phone_from_scan_pairing(text) to authenticated;
revoke all on function public.revoke_scan_pairing(text) from public, anon;
grant execute on function public.revoke_scan_pairing(text) to authenticated;

drop function if exists public.get_scan_history_summary();
create function public.get_scan_history_summary()
returns table (
  total_scans bigint,
  expired_scans bigint,
  possible_tampering_scans bigint,
  passed_scans bigint,
  human_review_scans bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication is required to read scan history.';
  end if;

  return query
  select
    count(*) as total_scans,
    count(*) filter (
      where scans.analysis_result #>> '{expiry_tampering,expiry_assessment,status}' = 'appears_expired'
    ) as expired_scans,
    count(*) filter (
      where scans.analysis_result #>> '{expiry_tampering,status}' in (
        'low_suspicion',
        'medium_suspicion',
        'high_suspicion'
      )
    ) as possible_tampering_scans,
    count(*) filter (
      where scans.analysis_result ->> 'status' = 'passed'
        and scans.analysis_result ->> 'review_required' = 'false'
    ) as passed_scans,
    count(*) filter (
      where scans.analysis_result ->> 'review_required' = 'true'
        or scans.analysis_result ->> 'status' in ('flagged', 'needs_human_review')
    ) as human_review_scans
  from public.scans as scans
  where scans.owner_uid = auth.uid()
    and scans.analysis_result is not null;
end;
$$;

revoke all on function public.get_scan_history_summary() from public, anon;
grant execute on function public.get_scan_history_summary() to authenticated;

drop function if exists public.get_shared_report(text);
create function public.get_shared_report(requested_code text)
returns table (
  id uuid,
  code text,
  panel text,
  status text,
  quality_status text,
  quality_issues text[],
  ocr_status text,
  ocr_preview text,
  ocr_text text,
  analysis_result jsonb,
  review_status text,
  review_decision text,
  review_notes text,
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
    coalesce(nullif(reports.ocr_text, ''), scans.ocr_text, ''),
    coalesce(reports.analysis_result, scans.analysis_result),
    reports.review_status,
    reports.review_decision,
    reports.review_notes,
    reports.display_name,
    reports.created_at
  from public.shared_reports as reports
  join public.scans as scans on scans.id = reports.scan_id
  where reports.code = upper(btrim(requested_code))
    and auth.uid() is not null
  limit 1;
$$;

revoke all on function public.get_shared_report(text) from public, anon;
grant execute on function public.get_shared_report(text) to authenticated;

drop function if exists public.submit_shared_report_review(text, text, text);
create function public.submit_shared_report_review(
  requested_code text,
  requested_decision text,
  requested_notes text
)
returns table (
  review_status text,
  review_decision text,
  review_notes text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_scan_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required to submit a review.';
  end if;
  if requested_decision not in (
    'confirmed_expired',
    'not_expired',
    'suspected_print_tampering',
    'unable_to_verify'
  ) then
    raise exception 'The human review decision is invalid.';
  end if;
  if char_length(coalesce(requested_notes, '')) > 4000 then
    raise exception 'Human review notes must be 4000 characters or fewer.';
  end if;

  update public.shared_reports as reports
  set review_status = 'completed',
      review_decision = requested_decision,
      review_notes = btrim(coalesce(requested_notes, '')),
      reviewed_at = now()
  where reports.code = upper(btrim(requested_code))
    and reports.review_status = 'pending'
  returning reports.scan_id into target_scan_id;

  if target_scan_id is null then
    raise exception 'The report was not found or has already been reviewed.';
  end if;

  update public.scans as scans
  set review_status = 'completed',
      review_decision = requested_decision,
      review_notes = btrim(coalesce(requested_notes, '')),
      reviewed_at = now(),
      updated_at = now()
  where scans.id = target_scan_id;

  return query
  select reports.review_status, reports.review_decision, reports.review_notes
  from public.shared_reports as reports
  where reports.code = upper(btrim(requested_code));
end;
$$;

revoke all on function public.submit_shared_report_review(text, text, text) from public, anon;
grant execute on function public.submit_shared_report_review(text, text, text) to authenticated;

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

drop policy if exists "Paired dashboards read linked scan images" on storage.objects;
create policy "Paired dashboards read linked scan images"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'scan-images'
    and exists (
      select 1
      from public.shared_reports as reports
      join public.scan_pairings as pairings on pairings.id = reports.pairing_id
      where reports.image_path = storage.objects.name
        and pairings.owner_uid = (select auth.uid())
        and pairings.revoked_at is null
        and (pairings.expires_at is null or pairings.expires_at > now())
    )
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
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'shared_reports'
    )
  then
    execute 'alter publication supabase_realtime add table public.shared_reports';
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'scan_pairings'
    )
  then
    execute 'alter publication supabase_realtime add table public.scan_pairings';
  end if;
end;
$$;
