-- Update: budgets for each funder, a documents library, stories written from a child's page,
-- and courses and work for each child.
--
--   1. budgets + budget_lines: what a funder allocated for a period (e.g. Third Ladder, Q1), split into
--      lines by expense category. Expenses "paid from" that funder in the period count against them.
--   2. documents: cover letters, monthly reports and other files, by category, month and year
--      (the files go in the existing private "documents" folder).
--   3. stories.child_id: a website story can belong to a child, so it can be written from their page.
--      The website can still read only published stories, and never sees which child a story belongs to.
--   4. child_courses + children.occupation: courses studied or finished, and what they do now.
--
-- Only adds tables and columns: no existing record is changed or removed.
-- Run once in Supabase: SQL Editor → New query → paste this file → Run. Safe to re-run.

begin;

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

commit;
