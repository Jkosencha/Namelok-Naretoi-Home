# Setting up the dashboard

The dashboard (`admin/`) and the website store their data in [Supabase](https://supabase.com), a hosted database with secure logins and photo storage. The free plan is enough for Namelok. Setup takes about 15 minutes and only needs doing once.

## 1. Create the Supabase project

1. Sign up at supabase.com and click **New project**.
2. Name it `namelok`, choose a strong database password (save it somewhere safe), and pick the region closest to Kenya (e.g. *Frankfurt* or *London*).
3. Wait a minute or two for the project to start.

## 2. Create the tables

1. In the project, open **SQL Editor → New query**.
2. Paste the whole of `supabase/schema.sql` and click **Run**.
3. Open another new query, paste `supabase/seed.sql` and click **Run**. This copies in the stories and gallery photos the website shows today.

Both files are safe to run again later; they never delete data.

## 3. Lock down sign-ups

Only people you add should be able to sign in.

1. Go to **Authentication → Sign In / Providers** (or **Providers → Email**).
2. Turn **off** "Allow new users to sign up".

## 4. Add the first admin


1. **Authentication → Users → Add user → Create new user.** Enter their email and a strong password, and tick **Auto confirm user**.
2. Copy the new user's **UID** from the users list.
3. In **SQL Editor**, run (with their UID and email):

   ```sql
   insert into public.admins (user_id, email)
   values ('PASTE-THE-UID-HERE', 'their@email.com');
   ```

A signed-in account that is **not** in this list can't see anything, so a forgotten test account can never open children's records.

Everyone after that is invited from the dashboard (step 6).

## 5. Connect the website and dashboard

1. Open **Project Settings → API**.
2. Copy the **Project URL** and the **anon / public** key into `js/supabase-config.js`:

   ```js
   window.NAMELOK_SUPABASE = {
     url: "https://xxxxxxxx.supabase.co",
     anonKey: "eyJhbGciOi...",
   };
   ```

   The anon key is meant to be public; the database's security rules decide what it can see. **Never** put the `service_role` key in this file or anywhere on the website.
3. Publish the site. The dashboard is at `/admin/` (for example `https://your-site/admin/`).

## 6. Invite staff from the dashboard

Inviting needs Supabase's secret key, which never goes in the website, so it runs as a small function on Supabase:

1. **Edge Functions → Deploy a new function → Via editor.** Name it `invite-staff`, paste `supabase/functions/invite-staff/index.ts`, and click **Deploy**.
2. **Authentication → URL Configuration → Redirect URLs:** add the dashboard's address, for example `https://namelok-naretoi-home.netlify.app/admin/`.

Then, in the dashboard: **Staff → open the person → Invite to the dashboard.** They get an email to set their password. **Remove access** on the same page takes it away again.

## 7. Emails: alerts, auto-replies, replies and thank-yous

Emails are sent from a Gmail account through two small functions on Supabase:

- `site-message`: when someone uses the Contact or Donate page, it saves the message or gift, emails Namelok's inbox (the **Email address** in Stats & details), and sends the person a short "we received it" email.
- `send-email`: lets admins reply to messages from **Messages → Reply**, and email donors a thank-you with a receipt (**Donations → Confirm**, or **Send thank-you** on a donation).

Until this is set up, the website still saves every message and gift to the dashboard; only the emails are missing.

1. **Make a Gmail app password.** Sign in to the Gmail account that will send the emails. Go to <https://myaccount.google.com/security>, turn on **2-Step Verification** if it's off, then open <https://myaccount.google.com/apppasswords>, name it `Namelok website`, and click **Create**. Copy the 16-letter password. (It only works for sending mail; it can't be used to sign in to the account.)
2. **Supabase → Edge Functions → Secrets.** Add:
   - `GMAIL_USER`: the Gmail address, e.g. `namelok...@gmail.com`
   - `GMAIL_APP_PASSWORD`: the 16-letter app password
3. **Edge Functions → Deploy a new function → Via editor.** Name it `site-message`, paste `supabase/functions/site-message/index.ts`, and click **Deploy**. Then open the function's **Details** and turn **off** "Verify JWT" (website visitors have no login), and **Save**.
4. **Deploy another function** named `send-email` with `supabase/functions/send-email/index.ts`. Leave "Verify JWT" **on**.
5. Test it: send a message from the website's Contact page with your own email. Namelok's inbox gets the message and you get the "we received your message" email. Then reply to it from **Messages** on the dashboard.

Later, with Namelok's own domain: add secrets `SMTP_HOST` (and `SMTP_PORT` if it isn't 465) for the new email provider, and change `GMAIL_USER` / `GMAIL_APP_PASSWORD` to that mailbox's login. Nothing else changes.

## Updating a database that's already in use

New features come with a file in `supabase/updates/`. Run each new one once, oldest first, in **SQL Editor**.

- Download a backup first: open each table in **Table Editor** and choose **Export → CSV** (children, child_events, donations, donors, expenses, staff at least).
- The updates only add and link things; they never delete records, and each runs all-or-nothing.

## What the public can and can't see

| Data | Public website | Admins |
|---|---|---|
| Published stories, gallery photos, stats, contact & payment details | Read only | Full access |
| Draft stories, hidden photos | Hidden | Full access |
| Contact form | Can send a message, can't read any | Full access |
| Donate form ("I've sent my gift") | Can send a gift notice, can't read any | Full access |
| Replies sent from Messages | No access | Full access |
| Children, timelines, donations, donors, volunteers, school visits, items | No access | Full access |
| Children's photos (private storage) | No access | Viewable through 5-minute links |

Every change to children, timelines, donations and donors is recorded in `audit_log` (who and when, not the contents). Admins are signed out after 30 minutes without activity.

## Good practice for children's records

- Only record what you need to care for the child.
- Use the dashboard on trusted devices, and sign out on shared computers.
- On the public website, use a first name or a changed name in stories, and only publish photos where the child and guardian are comfortable.
- Supabase's free plan keeps daily backups for a short period. For long-term safety, export the data now and then (**Table Editor → table → Export to CSV**) and store it securely.
