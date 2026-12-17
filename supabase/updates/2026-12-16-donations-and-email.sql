-- Update: giving in KES and USD, gifts to confirm, email replies and thank-you emails.
--
--   site_settings   : a second bank account for US dollars (usd_bank_*), and Namelok's accounts filled in:
--                     KES  M-Pesa paybill 303030 (Absa), account 2034419275; Absa bank transfer
--                     USD  Co-operative Bank USD account 02120660922700
--                     Details are only filled in where nothing has been saved yet, so running this
--                     again never overwrites what was typed on the dashboard (Stats & details).
--   gift_notices    : "I've sent my gift" from the Donate page. The website can add one but never read
--                     them back. On the dashboard, Donations → To confirm, then one click records it.
--   confirm_gift()  : records a gift notice as a donation, linked to the donor, in one step.
--   message_replies : replies sent from the dashboard's Messages page, kept with the message.
--   donations.thanked_at : when a thank-you email went to the donor.
--
-- Only adds things: nothing existing is removed or changed.
-- Run once in Supabase: SQL Editor → New query → paste this file → Run. Safe to re-run.

begin;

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
    raise exception 'Too many gifts sent right now. Please try again later or call 0742 789 053.';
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

commit;
