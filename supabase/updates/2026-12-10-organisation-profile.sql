-- Update: the organisation's profile and board, used by the dashboard's Organisation page and pitch deck.
--
--   org_profile   : registration, address, mission, vision, values, the Director's details, and what
--                   Namelok is asking donors for. Private (dashboard only); the website does not read it.
--   board_members : name, role, a short bio, contacts and a photo (photos go in the private folder).
--
-- Only adds tables and starting text: nothing existing is changed. Starting text is only filled in
-- where nothing has been saved yet, so running this again never overwrites your edits.
-- Run once in Supabase: SQL Editor → New query → paste this file → Run. Safe to re-run.

begin;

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

commit;
