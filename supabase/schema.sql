-- Namelok Naretoi Home: database for the website and the admin dashboard.
-- Run once in Supabase: Dashboard → SQL Editor → New query → paste this file → Run.
-- Safe to re-run: every object is created with IF NOT EXISTS / OR REPLACE.
--
-- Security model
--   * Public website (anon key): can READ published stories, gallery photos and site
--     settings, and can INSERT contact messages. Nothing else.
--   * Admins: users listed in public.admins can read and write everything.
--   * Signed-in users who are NOT in public.admins get nothing, so an accidental
--     sign-up can never see children's records.


-- ─────────────────────────────────────────────────────────────
-- Admin allowlist
-- ─────────────────────────────────────────────────────────────
create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- Keep updated_at current on every edit
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Public website content
-- ─────────────────────────────────────────────────────────────

-- Key/value settings shown on the site: stats, contact details, payment details
create table if not exists public.site_settings (
  key        text primary key,
  value      text not null default '',
  label      text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.stories (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9-]+$'),
  title       text not null check (char_length(title) between 1 and 200),
  child_name  text not null default '',
  age         text not null default '',
  category    text not null default 'rescue' check (category in ('rescue', 'disability', 'education', 'community')),
  summary     text not null default '',
  body        text not null default '',
  image_url   text not null default '',
  featured    boolean not null default false,
  published   boolean not null default false,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.gallery_photos (
  id          uuid primary key default gen_random_uuid(),
  image_url   text not null,
  caption     text not null default '',
  category    text not null default 'home' check (category in ('home', 'school', 'health')),
  published   boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Messages from the website contact form
create table if not exists public.contact_messages (
  id          uuid primary key default gen_random_uuid(),
  first_name  text not null check (char_length(first_name) between 1 and 100),
  last_name   text not null default '' check (char_length(last_name) <= 100),
  email       text not null check (char_length(email) between 3 and 200),
  reason      text not null default '' check (char_length(reason) <= 100),
  message     text not null check (char_length(message) between 1 and 5000),
  status      text not null default 'new' check (status in ('new', 'read', 'replied', 'archived')),
  created_at  timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────
-- Private: children and their care
-- ─────────────────────────────────────────────────────────────
create table if not exists public.children (
  id                uuid primary key default gen_random_uuid(),
  first_name        text not null,
  last_name         text not null default '',
  date_of_birth     date,
  gender            text not null default '' check (gender in ('', 'female', 'male')),
  category          text not null default 'disability' check (category in ('disability', 'rescued_girl', 'rescued_boy', 'vulnerable')),
  status            text not null default 'in_care' constraint children_status_check
                      check (status in ('in_care', 'boarding_school', 'at_campus', 'graduated', 'reintegrated', 'exited')),
  left_on           date,                      -- when they finished school, went home or left
  leaving_note      text not null default '',
  admission_date    date,
  referral_channel  text not null default '' check (referral_channel in ('', 'chief', 'do', 'dc', 'court', 'hospital', 'school', 'family', 'self', 'other')),
  referral_details  text not null default '',
  guardian_name     text not null default '',
  guardian_phone    text not null default '',
  home_location     text not null default '',
  school_name       text not null default '',
  school_class      text not null default '',  -- extra class details, e.g. for a special needs unit
  -- Class moves up automatically: current class = class_level + years since class_year
  class_track       text not null default '' check (class_track in ('', 'cbc', '844', 'tertiary', 'special', 'none')),
  class_level       integer check (class_level is null or class_level >= 0),
  class_year        integer,
  medical_condition text not null default '',
  notes             text not null default '',
  photo_path        text not null default '',  -- how the child looks now (private "child-files" bucket)
  arrival_photo_path text not null default '', -- how the child looked when they came
  about             text not null default '',  -- a short description
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Current class for a child, worked out from the class and the year it was set (for reports and exports):
--    select first_name, public.current_class(class_track, class_level, class_year) from public.children;
create or replace function public.current_class(track text, level integer, set_year integer)
returns text
language sql
stable
as $$
  with ladder as (
    select case track
      when 'cbc' then array['PP1','PP2','Grade 1','Grade 2','Grade 3','Grade 4','Grade 5','Grade 6',
                            'Grade 7','Grade 8','Grade 9','Grade 10','Grade 11','Grade 12']
      when '844' then array['Form 1','Form 2','Form 3','Form 4']
      when 'tertiary' then array['Year 1','Year 2','Year 3','Year 4']
    end as classes
  ), now_level as (
    select classes, level + greatest(extract(year from current_date)::int - set_year, 0) as n from ladder
  )
  select case
    when track = 'special' then 'Special needs unit'
    when track = 'none' then 'Not in school'
    when classes is null or level is null or set_year is null then ''
    when n >= array_length(classes, 1) then 'Finished ' || classes[array_length(classes, 1)]
    else classes[n + 1]
  end
  from now_level;
$$;

-- Timeline for each child: surgeries, follow-ups, school reports, court dates…
create table if not exists public.child_events (
  id          uuid primary key default gen_random_uuid(),
  child_id    uuid not null references public.children (id) on delete cascade,
  event_date  date not null default current_date,
  type        text not null default 'other' check (type in ('medical', 'school', 'case', 'follow_up', 'other')),
  title       text not null,
  details     text not null default '',
  created_at  timestamptz not null default now()
);

-- A small photo gallery for each child (private "child-files" bucket)
create table if not exists public.child_photos (
  id          uuid primary key default gen_random_uuid(),
  child_id    uuid not null references public.children (id) on delete cascade,
  path        text not null,
  caption     text not null default '' check (char_length(caption) <= 300),
  taken_on    date,
  created_at  timestamptz not null default now()
);
create index if not exists child_photos_child on public.child_photos (child_id, taken_on);

-- ─────────────────────────────────────────────────────────────
-- Private: donations
-- ─────────────────────────────────────────────────────────────
create table if not exists public.donors (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  organisation  text not null default '',
  email         text not null default '',
  phone         text not null default '',
  notes         text not null default '',
  giving_pattern text not null default '' constraint donors_giving_pattern_check
                   check (giving_pattern in ('', 'one_off', 'monthly', 'quarterly', 'twice_yearly', 'annual')),
  currency      text not null default 'KES',   -- the currency they usually give in
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.donations (
  id           uuid primary key default gen_random_uuid(),
  donor_id     uuid references public.donors (id) on delete set null,
  donor_name   text not null default '',
  amount       numeric(12, 2) not null check (amount >= 0),   -- received, in KES
  currency     text not null default 'KES' constraint donations_currency_check check (currency in ('KES', 'USD', 'GBP', 'EUR')),
  original_amount numeric(12, 2) check (original_amount is null or original_amount >= 0),  -- e.g. 1000 (USD)
  exchange_rate   numeric(12, 4) check (exchange_rate is null or exchange_rate > 0),       -- e.g. 129.50
  method       text not null default 'mpesa' check (method in ('mpesa', 'bank', 'paypal', 'cash', 'in_kind')),
  reference    text not null default '',
  received_on  date not null default current_date,
  purpose      text not null default '',
  notes        text not null default '',
  created_at   timestamptz not null default now()
);

-- Money spent, optionally from one donor's funds, with a scanned receipt ("documents" folder)
create table if not exists public.expenses (
  id            uuid primary key default gen_random_uuid(),
  spent_on      date not null default current_date,
  description   text not null check (char_length(description) between 1 and 300),
  category      text not null default 'other' check (category in ('school_fees', 'school_items', 'medical', 'food', 'clothing',
                    'hygiene', 'transport', 'utilities', 'building', 'outreach', 'admin', 'other')),
  amount        numeric(12, 2) not null check (amount >= 0),          -- KES
  donor_id      uuid references public.donors (id) on delete set null, -- null = general funds
  donation_id   uuid references public.donations (id) on delete set null, -- a specific gift it was paid from
  child_id      uuid references public.children (id) on delete set null,
  vendor        text not null default '',
  receipt_path  text not null default '',
  receipt_name  text not null default '',
  notes         text not null default '',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists expenses_donor on public.expenses (donor_id, spent_on);
create index if not exists expenses_donation on public.expenses (donation_id);

-- A donor supporting a specific child
create table if not exists public.sponsorships (
  id          uuid primary key default gen_random_uuid(),
  donor_id    uuid not null references public.donors (id) on delete cascade,
  child_id    uuid not null references public.children (id) on delete cascade,
  started_on  date,
  ended_on    date,
  amount      numeric(12, 2) check (amount is null or amount >= 0),
  currency    text not null default 'KES' check (currency in ('KES', 'USD', 'GBP', 'EUR')),
  frequency   text not null default '' check (frequency in ('', 'one_off', 'monthly', 'quarterly', 'twice_yearly', 'annual')),
  notes       text not null default '',
  created_at  timestamptz not null default now(),
  check (ended_on is null or started_on is null or ended_on >= started_on)
);

-- ─────────────────────────────────────────────────────────────
-- Private: volunteers and school outreach
-- ─────────────────────────────────────────────────────────────
create table if not exists public.volunteers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  email       text not null default '',
  phone       text not null default '',
  role        text not null default 'other' check (role in ('speaker', 'mentor', 'outreach', 'donations', 'other')),
  status      text not null default 'new' check (status in ('new', 'contacted', 'active', 'inactive')),
  notes       text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.outreach_visits (
  id               uuid primary key default gen_random_uuid(),
  school_name      text not null,
  location         text not null default '',
  visit_date       date not null default current_date,
  girls_reached    integer not null default 0 check (girls_reached >= 0),
  boys_reached     integer not null default 0 check (boys_reached >= 0),
  parents_reached  integer not null default 0 check (parents_reached >= 0),
  topics           text not null default '',
  notes            text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- Items handed out (pads, panties, boxers, balls, socks, books…), optionally tied to a visit
create table if not exists public.distributions (
  id              uuid primary key default gen_random_uuid(),
  visit_id        uuid references public.outreach_visits (id) on delete set null,
  item            text not null check (item in ('pads', 'panties', 'boxers', 'balls', 'socks', 'books', 'other')),
  quantity        integer not null check (quantity > 0),
  distributed_on  date not null default current_date,
  notes           text not null default '',
  created_at      timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────
-- Audit trail for sensitive tables: who changed which record, and when.
-- Stores no record contents, only the fact of the change.
-- ─────────────────────────────────────────────────────────────
create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  table_name  text not null,
  record_id   uuid,
  action      text not null,
  user_id     uuid,
  at          timestamptz not null default now()
);

create or replace function public.write_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_log (table_name, record_id, action, user_id)
  values (tg_table_name, coalesce(new.id, old.id), tg_op, auth.uid());
  return coalesce(new, old);
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Triggers
-- ─────────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['site_settings', 'stories', 'gallery_photos', 'children', 'donors', 'volunteers', 'outreach_visits', 'expenses']
  loop
    execute format('drop trigger if exists touch_%1$s on public.%1$s', t);
    execute format('create trigger touch_%1$s before update on public.%1$s for each row execute function public.touch_updated_at()', t);
  end loop;
  foreach t in array array['children', 'child_events', 'child_photos', 'donations', 'donors', 'expenses', 'sponsorships']
  loop
    execute format('drop trigger if exists audit_%1$s on public.%1$s', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$s for each row execute function public.write_audit()', t);
  end loop;
end $$;

-- ─────────────────────────────────────────────────────────────
-- Row Level Security
-- ─────────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['admins', 'site_settings', 'stories', 'gallery_photos', 'contact_messages', 'children',
                           'child_events', 'child_photos', 'donors', 'donations', 'expenses', 'sponsorships', 'volunteers', 'outreach_visits', 'distributions', 'audit_log']
  loop
    execute format('alter table public.%I enable row level security', t);
    -- Admins: full access to everything (audit_log is read-only, see below)
    execute format('drop policy if exists admin_all on public.%I', t);
    if t = 'audit_log' then
      execute format('create policy admin_all on public.%I for select to authenticated using (public.is_admin())', t);
    else
      execute format('create policy admin_all on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    end if;
  end loop;
end $$;

-- Public website: read published content
drop policy if exists public_read on public.site_settings;
create policy public_read on public.site_settings for select to anon, authenticated using (true);

drop policy if exists public_read on public.stories;
create policy public_read on public.stories for select to anon, authenticated using (published);

drop policy if exists public_read on public.gallery_photos;
create policy public_read on public.gallery_photos for select to anon, authenticated using (published);

-- Public website: send a contact message (cannot read any back)
drop policy if exists public_insert on public.contact_messages;
create policy public_insert on public.contact_messages for insert to anon, authenticated
  with check (status = 'new');

-- Table privileges (RLS above decides which rows)
grant usage on schema public to anon, authenticated;
grant select on public.site_settings, public.stories, public.gallery_photos to anon;
grant insert (first_name, last_name, email, reason, message) on public.contact_messages to anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke insert, update, delete on public.audit_log from authenticated;

-- ─────────────────────────────────────────────────────────────
-- File storage
--   site-media  : public photos used on the website (anyone can view, admins upload)
--   child-files : private photos/documents for children's records (admins only)
-- ─────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public)
values ('site-media', 'site-media', true), ('child-files', 'child-files', false)
on conflict (id) do update set public = excluded.public;

drop policy if exists site_media_admin_write on storage.objects;
create policy site_media_admin_write on storage.objects for all to authenticated
  using (bucket_id = 'site-media' and public.is_admin())
  with check (bucket_id = 'site-media' and public.is_admin());

drop policy if exists child_files_admin on storage.objects;
create policy child_files_admin on storage.objects for all to authenticated
  using (bucket_id = 'child-files' and public.is_admin())
  with check (bucket_id = 'child-files' and public.is_admin());

-- ─────────────────────────────────────────────────────────────
-- Starting content (matches what the website shows today)
-- ─────────────────────────────────────────────────────────────
insert into public.site_settings (key, value, label) values
  ('founded_year',       '1991', 'Year founded (years of service is counted from this)'),
  ('children_supported', '350',  'Children supported'),
  ('girls_rescued',      '50',   'Girls rescued'),
  ('phone',              '0722 537 380', 'Phone number'),
  ('email',              'jenniferkosencha@gmail.com', 'Email address'),
  ('mpesa_paybill',      '', 'M-Pesa paybill number'),
  ('mpesa_account',      '', 'M-Pesa account number'),
  ('bank_name',          '', 'Bank name'),
  ('bank_account_name',  '', 'Bank account name'),
  ('bank_account_number','', 'Bank account number'),
  ('bank_branch',        '', 'Bank branch'),
  ('bank_swift',         '', 'Bank SWIFT code (for donors abroad)'),
  ('paypal_email',       '', 'PayPal email')
on conflict (key) do nothing;

-- ─────────────────────────────────────────────────────────────
-- Saved reports and the private "documents" folder
-- ─────────────────────────────────────────────────────────────
create table if not exists public.reports (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (char_length(title) between 1 and 200),
  kind          text not null default 'monthly' constraint reports_kind_check check (kind in ('daily', 'monthly', 'quarterly', 'annual', 'custom')),
  period_start  date not null,
  period_end    date not null,
  donor_id      uuid references public.donors (id) on delete set null,
  donor_name    text not null default '',          -- who the report is for ('' = all donors)
  status        text not null default 'draft' check (status in ('draft', 'final')),
  summary       text not null default '',
  highlights    text not null default '',
  challenges    text not null default '',
  next_steps    text not null default '',
  figures       jsonb,                              -- numbers as they were when the report was made
  document_html text,                               -- the document as edited by hand (null = built from the figures)
  file_path     text not null default '',           -- an uploaded report file in the "documents" folder
  file_name     text not null default '',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (period_end >= period_start)
);

alter table public.reports enable row level security;
drop policy if exists admin_all on public.reports;
create policy admin_all on public.reports for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.reports to authenticated;

drop trigger if exists touch_reports on public.reports;
create trigger touch_reports before update on public.reports
  for each row execute function public.touch_updated_at();
drop trigger if exists audit_reports on public.reports;
create trigger audit_reports after insert or update or delete on public.reports
  for each row execute function public.write_audit();

-- Private folder for uploaded documents (reports, proposals, contracts…): admins only
insert into storage.buckets (id, name, public) values ('documents', 'documents', false)
on conflict (id) do update set public = false;

drop policy if exists documents_admin on storage.objects;
create policy documents_admin on storage.objects for all to authenticated
  using (bucket_id = 'documents' and public.is_admin())
  with check (bucket_id = 'documents' and public.is_admin());

-- ─────────────────────────────────────────────────────────────
-- Calendar events
-- ─────────────────────────────────────────────────────────────
create table if not exists public.calendar_events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 1 and 200),
  kind        text not null default 'meeting' check (kind in ('meeting', 'board', 'donor', 'event', 'holiday', 'other')),
  starts_on   date not null,
  ends_on     date,                                  -- for events lasting several days
  start_time  text not null default '' check (start_time = '' or start_time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  location    text not null default '',
  notes       text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);

alter table public.calendar_events enable row level security;
drop policy if exists admin_all on public.calendar_events;
create policy admin_all on public.calendar_events for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.calendar_events to authenticated;

drop trigger if exists touch_calendar_events on public.calendar_events;
create trigger touch_calendar_events before update on public.calendar_events
  for each row execute function public.touch_updated_at();

-- ─────────────────────────────────────────────────────────────
-- Staff
-- ─────────────────────────────────────────────────────────────
-- Staff: records and documents only (no salaries)
create table if not exists public.staff (
  id                 uuid primary key default gen_random_uuid(),
  full_name          text not null check (char_length(full_name) between 1 and 150),
  role               text not null default '',
  email              text not null default '',
  phone              text not null default '',
  start_date         date,
  contract_type      text not null default '' check (contract_type in ('', 'permanent', 'fixed_term', 'casual', 'volunteer')),
  status             text not null default 'active' check (status in ('active', 'left')),
  id_number          text not null default '',
  next_of_kin_name   text not null default '',
  next_of_kin_phone  text not null default '',
  notes              text not null default '',
  user_id            uuid references auth.users (id) on delete set null,  -- their dashboard login, once invited
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- Contracts, CVs, copies of ID… (files in the private "documents" folder)
create table if not exists public.staff_documents (
  id          uuid primary key default gen_random_uuid(),
  staff_id    uuid not null references public.staff (id) on delete cascade,
  title       text not null default '',
  file_path   text not null,
  file_name   text not null default '',
  created_at  timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['staff', 'staff_documents']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format('create policy admin_all on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop trigger if exists audit_%1$s on public.%1$s', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$s for each row execute function public.write_audit()', t);
  end loop;
end $$;
drop trigger if exists touch_staff on public.staff;
create trigger touch_staff before update on public.staff
  for each row execute function public.touch_updated_at();

-- ─────────────────────────────────────────────────────────────
-- Connected records and security (see supabase/updates/2026-11-09b-connections-and-security.sql)
-- ─────────────────────────────────────────────────────────────
-- ─────────────────────────────────────────────────────────────
-- 1. Donations ↔ donors
-- ─────────────────────────────────────────────────────────────
-- A donation from a named person or organisation always belongs to a donor:
-- the existing donor with that name, or a new one created on the spot.
-- "Anonymous" (or no name) stays unlinked.
create or replace function public.is_anonymous_name(n text)
returns boolean language sql immutable as $$
  select btrim(coalesce(n, '')) = '' or lower(btrim(n)) in ('anonymous', 'anon', 'well-wisher', 'well wisher', 'unknown');
$$;

create or replace function public.link_donation_donor()
returns trigger language plpgsql set search_path = public as $$
declare found_id uuid;
begin
  if new.donor_id is not null then
    -- keep the shown name in step with the donor record
    select coalesce(name, new.donor_name) into new.donor_name from public.donors where id = new.donor_id;
    return new;
  end if;
  new.donor_name := btrim(coalesce(new.donor_name, ''));
  if public.is_anonymous_name(new.donor_name) then return new; end if;
  select id into found_id from public.donors where lower(btrim(name)) = lower(new.donor_name) order by created_at limit 1;
  if found_id is null then
    insert into public.donors (name, currency) values (new.donor_name, coalesce(new.currency, 'KES')) returning id into found_id;
  end if;
  new.donor_id := found_id;
  return new;
end $$;
drop trigger if exists link_donor on public.donations;
create trigger link_donor before insert or update of donor_id, donor_name on public.donations
  for each row execute function public.link_donation_donor();

-- Renaming a donor updates the name shown on their donations
create or replace function public.sync_donor_name()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.name is distinct from old.name then
    update public.donations set donor_name = new.name where donor_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists sync_donor_name on public.donors;
create trigger sync_donor_name after update of name on public.donors
  for each row execute function public.sync_donor_name();

-- Link the donations already recorded: create donors for names that have none yet, then link by name
insert into public.donors (name, currency)
select distinct on (lower(btrim(d.donor_name))) btrim(d.donor_name), d.currency
  from public.donations d
 where d.donor_id is null and not public.is_anonymous_name(d.donor_name)
   and not exists (select 1 from public.donors x where lower(btrim(x.name)) = lower(btrim(d.donor_name)))
 order by lower(btrim(d.donor_name)), d.received_on;
update public.donations d set donor_id = x.id
  from (select distinct on (lower(btrim(name))) id, lower(btrim(name)) as k from public.donors order by lower(btrim(name)), created_at) x
 where d.donor_id is null and lower(btrim(d.donor_name)) = x.k;

-- ─────────────────────────────────────────────────────────────
-- 2. Expenses ↔ donations: an expense paid from a gift is paid from that gift's donor
-- ─────────────────────────────────────────────────────────────
create or replace function public.expense_donor_from_donation()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.donation_id is not null then
    select donor_id into new.donor_id from public.donations where id = new.donation_id;
  end if;
  return new;
end $$;
drop trigger if exists expense_donor on public.expenses;
create trigger expense_donor before insert or update of donation_id, donor_id on public.expenses
  for each row execute function public.expense_donor_from_donation();

create or replace function public.donation_donor_to_expenses()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.donor_id is distinct from old.donor_id then
    update public.expenses set donor_id = new.donor_id where donation_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists donation_donor_to_expenses on public.donations;
create trigger donation_donor_to_expenses after update of donor_id on public.donations
  for each row execute function public.donation_donor_to_expenses();

update public.expenses e set donor_id = d.donor_id
  from public.donations d where e.donation_id = d.id and e.donor_id is distinct from d.donor_id;

-- ─────────────────────────────────────────────────────────────
-- 3. School visits ↔ items handed out: moving a visit's date moves its items too
-- ─────────────────────────────────────────────────────────────
create or replace function public.visit_date_to_items()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.visit_date is distinct from old.visit_date then
    update public.distributions set distributed_on = new.visit_date
     where visit_id = new.id and distributed_on = old.visit_date;
  end if;
  return new;
end $$;
drop trigger if exists visit_date_to_items on public.outreach_visits;
create trigger visit_date_to_items after update of visit_date on public.outreach_visits
  for each row execute function public.visit_date_to_items();

-- ─────────────────────────────────────────────────────────────
-- 4. Security
-- ─────────────────────────────────────────────────────────────
-- Visitors to the website (the "anon" role) can read only the published website content and
-- send a contact message. Everything else is closed to them, now and for tables added later.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
grant select on public.site_settings, public.stories, public.gallery_photos to anon;
grant insert (first_name, last_name, email, reason, message) on public.contact_messages to anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon, public;

-- Database functions can only be called by signed-in users (row rules still decide what they see)
revoke execute on all functions in schema public from anon, public;
grant execute on all functions in schema public to authenticated;

-- Slow down anyone flooding the contact form
create or replace function public.limit_contact_messages()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.contact_messages where created_at > now() - interval '10 minutes') >= 30
     or (select count(*) from public.contact_messages where lower(email) = lower(new.email) and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many messages right now. Please try again later or call 0722 537 380.';
  end if;
  return new;
end $$;
revoke execute on function public.limit_contact_messages() from anon, public;
drop trigger if exists limit_contact_messages on public.contact_messages;
create trigger limit_contact_messages before insert on public.contact_messages
  for each row execute function public.limit_contact_messages();

-- Audit trail on everything sensitive, including who changes bank details or gives someone access.
-- Records which row changed (and for settings, which setting), never the contents.
alter table public.audit_log add column if not exists record_key text;
create or replace function public.write_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare r jsonb := coalesce(to_jsonb(new), to_jsonb(old));
begin
  insert into public.audit_log (table_name, record_id, record_key, action, user_id)
  values (tg_table_name,
          case when r->>'id' ~ '^[0-9a-fA-F-]{36}$' then (r->>'id')::uuid end,
          coalesce(r->>'id', r->>'key', r->>'user_id'),
          tg_op, auth.uid());
  return coalesce(new, old);
end $$;
do $$
declare t text;
begin
  foreach t in array array['admins', 'site_settings', 'stories', 'gallery_photos', 'volunteers', 'outreach_visits',
                           'distributions', 'calendar_events', 'contact_messages']
  loop
    execute format('drop trigger if exists audit_%1$s on public.%1$s', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$s for each row execute function public.write_audit()', t);
  end loop;
end $$;

-- Uploads: limit size and file type, so nothing but photos can go in the public folder
update storage.buckets set file_size_limit = 8 * 1024 * 1024,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif']
 where id in ('site-media', 'child-files');
update storage.buckets set public = false, file_size_limit = 20 * 1024 * 1024,
       allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
         'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
         'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
         'application/vnd.oasis.opendocument.text']
 where id = 'documents';
update storage.buckets set public = false where id = 'child-files';

-- ─────────────────────────────────────────────────────────────
-- Budgets, documents library, stories from a child's page, courses and work
-- (see supabase/updates/2026-12-09-budgets-documents-courses.sql)
-- ─────────────────────────────────────────────────────────────
-- ─────────────────────────────────────────────────────────────
-- 1. Budgets
-- ─────────────────────────────────────────────────────────────
create table if not exists public.budgets (
  id              uuid primary key default gen_random_uuid(),
  donor_id        uuid references public.donors (id) on delete set null,   -- null = general funds
  title           text not null check (char_length(title) between 1 and 200),
  period_start    date not null,
  period_end      date not null,
  amount          numeric(12, 2) not null default 0 check (amount >= 0),    -- total allocated, in KES
  currency        text not null default 'KES' check (currency in ('KES', 'USD', 'GBP', 'EUR')),
  original_amount numeric(12, 2) check (original_amount is null or original_amount >= 0),  -- e.g. 6000 (USD)
  exchange_rate   numeric(12, 4) check (exchange_rate is null or exchange_rate > 0),
  notes           text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (period_end >= period_start)
);
create index if not exists budgets_donor on public.budgets (donor_id, period_start);

-- One line per expense category in each budget, so every expense finds its line on its own
create table if not exists public.budget_lines (
  id          uuid primary key default gen_random_uuid(),
  budget_id   uuid not null references public.budgets (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 200),
  category    text not null default 'other' check (category in ('school_fees', 'school_items', 'medical', 'food', 'clothing',
                'hygiene', 'transport', 'utilities', 'building', 'outreach', 'admin', 'other')),
  amount      numeric(12, 2) not null default 0 check (amount >= 0),   -- KES
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  unique (budget_id, category)
);

-- ─────────────────────────────────────────────────────────────
-- 2. Documents library
-- ─────────────────────────────────────────────────────────────
create table if not exists public.documents (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 1 and 200),
  category    text not null default 'other' check (category in ('cover_letter', 'monthly_report', 'quarterly_report',
                'annual_report', 'budget', 'financial', 'proposal', 'agreement', 'other')),
  doc_year    integer not null check (doc_year between 1990 and 2100),
  doc_month   integer check (doc_month is null or doc_month between 1 and 12),   -- null = the whole year
  donor_id    uuid references public.donors (id) on delete set null,             -- who it is for, if anyone
  file_path   text not null,
  file_name   text not null default '',
  file_size   bigint check (file_size is null or file_size >= 0),
  notes       text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists documents_period on public.documents (doc_year, doc_month);

-- ─────────────────────────────────────────────────────────────
-- 3. Stories ↔ children
-- ─────────────────────────────────────────────────────────────
alter table public.stories add column if not exists child_id uuid references public.children (id) on delete set null;
create index if not exists stories_child on public.stories (child_id);

-- The website reads stories with the public key: let it read every column except child_id
revoke select on public.stories from anon;
grant select (id, slug, title, child_name, age, category, summary, body, image_url, featured, published, sort_order, created_at, updated_at)
  on public.stories to anon;

-- ─────────────────────────────────────────────────────────────
-- 4. Courses and work
-- ─────────────────────────────────────────────────────────────
create table if not exists public.child_courses (
  id           uuid primary key default gen_random_uuid(),
  child_id     uuid not null references public.children (id) on delete cascade,
  course       text not null check (char_length(course) between 1 and 200),    -- e.g. Diploma in Journalism
  institution  text not null default '',
  level        text not null default '' check (level in ('', 'certificate', 'diploma', 'degree', 'masters', 'vocational', 'short_course', 'other')),
  status       text not null default 'studying' check (status in ('studying', 'completed', 'paused', 'stopped')),
  start_year   integer check (start_year is null or start_year between 1990 and 2100),
  end_year     integer check (end_year is null or end_year between 1990 and 2100),  -- finished, or expected to finish
  notes        text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (end_year is null or start_year is null or end_year >= start_year)
);
create index if not exists child_courses_child on public.child_courses (child_id, start_year);

alter table public.children add column if not exists occupation text not null default '';  -- what they do now, e.g. a job

-- ─────────────────────────────────────────────────────────────
-- Security, audit trail and "last changed" for the new tables
-- ─────────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['budgets', 'budget_lines', 'documents', 'child_courses']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format('create policy admin_all on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop trigger if exists audit_%1$s on public.%1$s', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$s for each row execute function public.write_audit()', t);
  end loop;
  foreach t in array array['budgets', 'documents', 'child_courses']
  loop
    execute format('drop trigger if exists touch_%1$s on public.%1$s', t);
    execute format('create trigger touch_%1$s before update on public.%1$s for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- ─────────────────────────────────────────────────────────────
-- Organisation profile and board (see supabase/updates/2026-12-10-organisation-profile.sql)
-- ─────────────────────────────────────────────────────────────
create table if not exists public.org_profile (
  key         text primary key check (key ~ '^[a-z_]+$'),
  value       text not null default '' check (char_length(value) <= 10000),
  updated_at  timestamptz not null default now()
);

create table if not exists public.board_members (
  id          uuid primary key default gen_random_uuid(),
  full_name   text not null check (char_length(full_name) between 1 and 150),
  role        text not null default '',            -- e.g. Chair, Treasurer, Secretary, Member
  about       text not null default '' check (char_length(about) <= 2000),
  phone       text not null default '',
  email       text not null default '',
  photo_path  text not null default '',            -- private "child-files" folder, under organisation/
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Starting text, taken from the website (edit it on the dashboard's Organisation page)
insert into public.org_profile (key, value) values
  ('org_name', 'Namelok Naretoi Home'),
  ('tagline', 'Care, protection and opportunity for every child.'),
  ('registration', ''),
  ('address', 'Narok, Kenya'),
  ('website', 'https://namelok-naretoi-home.netlify.app'),
  ('mission', 'Fostering a community where disabled children and rescued girls are given the opportunity to thrive and contribute, breaking barriers and promoting inclusivity and equality.'),
  ('vision', 'Empowering disabled children and marginalized girls by providing comprehensive support for their successful integration and fulfillment into society as valued individuals.'),
  ('values', ''),
  ('director_name', 'Franciska'),
  ('director_title', 'Founder and Director'),
  ('director_bio', ''),
  ('director_photo_path', ''),
  ('funding_ask', '')
on conflict (key) do nothing;

do $$
declare t text;
begin
  foreach t in array array['org_profile', 'board_members']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format('create policy admin_all on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop trigger if exists audit_%1$s on public.%1$s', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$s for each row execute function public.write_audit()', t);
    execute format('drop trigger if exists touch_%1$s on public.%1$s', t);
    execute format('create trigger touch_%1$s before update on public.%1$s for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- ─────────────────────────────────────────────────────────────
-- Giving in KES and USD, gifts to confirm, email replies and thank-yous
-- (see supabase/updates/2026-12-16-donations-and-email.sql)
-- ─────────────────────────────────────────────────────────────
-- 1. Giving details: Kenya shillings and US dollars
-- ─────────────────────────────────────────────────────────────
insert into public.site_settings (key, value, label) values
  ('usd_bank_name',           '', 'USD bank name'),
  ('usd_bank_account_name',   '', 'USD account name'),
  ('usd_bank_account_number', '', 'USD account number'),
  ('usd_bank_branch',         '', 'USD bank branch'),
  ('usd_bank_swift',          '', 'USD bank SWIFT code')
on conflict (key) do nothing;

update public.site_settings set label = 'KES bank name'           where key = 'bank_name'           and label = 'Bank name';
update public.site_settings set label = 'KES account name'        where key = 'bank_account_name'   and label = 'Bank account name';
update public.site_settings set label = 'KES account number'      where key = 'bank_account_number' and label = 'Bank account number';
update public.site_settings set label = 'KES bank branch'         where key = 'bank_branch'         and label = 'Bank branch';
update public.site_settings set label = 'KES bank SWIFT code'     where key = 'bank_swift'          and label = 'Bank SWIFT code (for donors abroad)';

update public.site_settings s set value = v.value
  from (values
    ('mpesa_paybill',           '303030'),
    ('mpesa_account',           '2034419275'),
    ('bank_name',               'Absa Bank Kenya'),
    ('bank_account_name',       'NAMELOK NARETOI HOME FOR THE HANDICAPPED'),
    ('bank_account_number',     '2034419275'),
    ('bank_swift',              'BARCKENX'),
    ('usd_bank_name',           'Co-operative Bank of Kenya'),
    ('usd_bank_account_name',   'NAMELOK NARETOI HOME FOR THE HANDICAPPED'),
    ('usd_bank_account_number', '02120660922700'),
    ('usd_bank_swift',          'KCOOKENA')
  ) as v(key, value)
 where s.key = v.key and s.value = '';

-- ─────────────────────────────────────────────────────────────
-- 2. Gifts to confirm
-- ─────────────────────────────────────────────────────────────
create table if not exists public.gift_notices (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 1 and 200),
  email        text not null check (char_length(email) between 3 and 200),
  amount       numeric(12, 2) not null check (amount > 0 and amount <= 100000000),  -- in `currency`
  currency     text not null default 'KES' check (currency in ('KES', 'USD')),
  method       text not null default 'mpesa' check (method in ('mpesa', 'bank', 'paypal')),
  reference    text not null default '' check (char_length(reference) <= 100),     -- M-Pesa code
  status       text not null default 'pending' check (status in ('pending', 'confirmed', 'not_received')),
  donation_id  uuid references public.donations (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Slow down anyone flooding the Donate form
create or replace function public.limit_gift_notices()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.gift_notices where created_at > now() - interval '10 minutes') >= 20
     or (select count(*) from public.gift_notices where lower(email) = lower(new.email) and created_at > now() - interval '1 hour') >= 3 then
    raise exception 'Too many gifts sent right now. Please try again later or call 0722 537 380.';
  end if;
  return new;
end $$;
revoke execute on function public.limit_gift_notices() from anon, public;
drop trigger if exists limit_gift_notices on public.gift_notices;
create trigger limit_gift_notices before insert on public.gift_notices
  for each row execute function public.limit_gift_notices();

-- ─────────────────────────────────────────────────────────────
-- 3. Replies to messages, and thank-you emails
-- ─────────────────────────────────────────────────────────────
create table if not exists public.message_replies (
  id          uuid primary key default gen_random_uuid(),
  message_id  uuid not null references public.contact_messages (id) on delete cascade,
  subject     text not null default '' check (char_length(subject) <= 200),
  body        text not null check (char_length(body) between 1 and 10000),
  sent_by     uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists message_replies_message_id on public.message_replies (message_id);

alter table public.donations add column if not exists thanked_at timestamptz;

-- ─────────────────────────────────────────────────────────────
-- 4. Security
-- ─────────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['gift_notices', 'message_replies']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format('create policy admin_all on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop trigger if exists audit_%1$s on public.%1$s', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$s for each row execute function public.write_audit()', t);
  end loop;
end $$;
drop trigger if exists touch_gift_notices on public.gift_notices;
create trigger touch_gift_notices before update on public.gift_notices for each row execute function public.touch_updated_at();

-- The website can send a gift notice (as "pending") but never read one back
drop policy if exists public_insert on public.gift_notices;
create policy public_insert on public.gift_notices for insert to anon, authenticated
  with check (status = 'pending' and donation_id is null);
grant insert (name, email, amount, currency, method, reference) on public.gift_notices to anon;

-- ─────────────────────────────────────────────────────────────
-- 5. Confirm a gift: record it as a donation, linked to the donor, in one step
-- ─────────────────────────────────────────────────────────────
--   p_amount : what arrived, in Kenya shillings
--   p_rate   : for US dollar gifts, the exchange rate used (KES per USD)
create or replace function public.confirm_gift(p_notice uuid, p_amount numeric, p_rate numeric default null,
                                               p_received_on date default null, p_purpose text default '')
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  n public.gift_notices;
  donor uuid;
  new_id uuid;
begin
  if not public.is_admin() then raise exception 'Only admins can confirm gifts.'; end if;
  select * into n from public.gift_notices where id = p_notice for update;
  if not found then raise exception 'This gift could not be found.'; end if;
  if n.status = 'confirmed' then raise exception 'This gift is already confirmed.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount that arrived, in KES.'; end if;
  if n.currency <> 'KES' and (p_rate is null or p_rate <= 0) then raise exception 'Enter the exchange rate used.'; end if;

  -- A donor with the same email; otherwise the donations trigger matches by name or adds a new donor
  select id into donor from public.donors
   where btrim(email) <> '' and lower(btrim(email)) = lower(btrim(n.email)) order by created_at limit 1;

  insert into public.donations (donor_id, donor_name, amount, currency, original_amount, exchange_rate,
                                method, reference, received_on, purpose, notes)
  values (donor, n.name, p_amount, n.currency,
          case when n.currency <> 'KES' then n.amount end, case when n.currency <> 'KES' then p_rate end,
          n.method, n.reference, coalesce(p_received_on, current_date), coalesce(p_purpose, ''),
          'Sent from the website''s Donate page')
  returning id, donor_id into new_id, donor;

  update public.donors set email = btrim(n.email) where id = donor and btrim(email) = '';
  update public.gift_notices set status = 'confirmed', donation_id = new_id where id = n.id;
  return new_id;
end $$;
revoke execute on function public.confirm_gift(uuid, numeric, numeric, date, text) from anon, public;
grant execute on function public.confirm_gift(uuid, numeric, numeric, date, text) to authenticated;
