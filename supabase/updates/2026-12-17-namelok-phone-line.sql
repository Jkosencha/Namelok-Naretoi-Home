-- Namelok's own phone line, 0742 789 053, replaces the Director's personal number.
-- Run once in Supabase: SQL Editor, paste all, Run. Safe to run again.
begin;

-- The number shown on the website (only if it is still the old one, so a newer change is kept)
update public.site_settings set value = '0742 789 053'
 where key = 'phone' and regexp_replace(value, '\D', '', 'g') in ('0722537380', '254722537380');

-- The messages shown when the contact or Donate form is used too often
create or replace function public.limit_contact_messages()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.contact_messages where created_at > now() - interval '10 minutes') >= 30
     or (select count(*) from public.contact_messages where lower(email) = lower(new.email) and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many messages right now. Please try again later or call 0742 789 053.';
  end if;
  return new;
end $$;
revoke execute on function public.limit_contact_messages() from anon, public;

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

commit;

select key, value from public.site_settings where key = 'phone';
