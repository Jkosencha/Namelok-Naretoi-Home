// Messages and gift notices from the website, with emails.
// Runs on Supabase (Edge Functions). Called by the Contact and Donate pages.
//
//   POST { kind: "message", first_name, last_name, email, phone, reason, message }
//   POST { kind: "gift", name, email, amount, currency, method, reference }
//
// 1. Saves it with the website's own (public) access, so the same rules and limits apply as
//    before: it can add a message or gift but never read anything back, and floods are refused.
// 2. Emails Namelok's inbox (the "Email address" in the dashboard's Stats & details), with
//    Reply-To set to the sender, so answering from Gmail goes straight to them.
// 3. Sends the sender a short, fixed "we received it" email. It never repeats what they typed,
//    so nobody can use the form to send their own words to someone else.
//
// Emails go through Gmail. Set these in Supabase → Edge Functions → Secrets:
//   GMAIL_USER          the Gmail address that sends, e.g. namelok...@gmail.com
//   GMAIL_APP_PASSWORD  a Gmail "app password" for it (not the normal password)
// Without them, messages and gifts are still saved; only the emails are skipped.
//
// Deploy: Supabase → Edge Functions → Deploy a new function → name it "site-message" → paste this
// file → Deploy, then in the function's Details turn OFF "Verify JWT" (the website has no login).

import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

// Gmail by default. After moving to Namelok's own domain, set SMTP_HOST (and SMTP_PORT) to that
// email provider's server, with GMAIL_USER / GMAIL_APP_PASSWORD as its login; nothing else changes.
const smtp = (o: { auth: { user: string; pass: string } }) => {
  const port = Number(Deno.env.get("SMTP_PORT") || 465);
  return nodemailer.createTransport({ host: Deno.env.get("SMTP_HOST") || "smtp.gmail.com", port, secure: port === 465, ...o });
};

const SITE = "https://namelok-naretoi-home.netlify.app";
const ALLOWED = [/^https:\/\/namelok-naretoi-home\.netlify\.app$/, /^https:\/\/[a-z0-9-]+--namelok-naretoi-home\.netlify\.app$/,
  /^https:\/\/(www\.)?nameloknaretoi(home)?\.(org|or\.ke)$/, /^http:\/\/localhost(:\d+)?$/];
const PHONE = "0722 537 380";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const clean = (s: unknown, max: number) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ");
const isEmail = (s: string) => /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/.test(s);
const money = (n: number, c: string) => `${c} ${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const METHOD: Record<string, string> = { mpesa: "M-Pesa", bank: "Bank transfer", paypal: "PayPal" };

// A simple branded email (navy band, white card), with the same words as plain text
function letter(paragraphs: string[], footer = `Namelok Naretoi Home · Narok, Kenya · ${PHONE}`) {
  const html = `<!doctype html><html><body style="margin:0;background:#f6f8fb;font-family:Arial,Helvetica,sans-serif;color:#1f2d3a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f8fb;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;overflow:hidden">
<tr><td style="background:#13324a;padding:18px 24px;color:#ffffff;font-size:18px;font-weight:bold">Namelok Naretoi Home<div style="height:3px;width:48px;background:#f5a623;margin-top:10px"></div></td></tr>
<tr><td style="padding:24px;font-size:15px;line-height:1.6">${paragraphs.map((p) => `<p style="margin:0 0 14px">${p}</p>`).join("")}</td></tr>
<tr><td style="padding:14px 24px;background:#e4edf6;font-size:12px;color:#5b6b78">${esc(footer)}</td></tr>
</table></td></tr></table></body></html>`;
  const text = paragraphs.map((p) => p.replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")).join("\n\n") + "\n\n--\n" + footer;
  return { html, text };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin") ?? "";
  const cors: Record<string, string> = {
    "Access-Control-Allow-Origin": ALLOWED.some((re) => re.test(origin)) ? origin : SITE,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (origin && !ALLOWED.some((re) => re.test(origin))) return reply({ error: "Not allowed from this website." }, 403);
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);
  if (Number(req.headers.get("content-length") ?? 0) > 20000) return reply({ error: "Too long." }, 413);

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }
  if (clean(b.website, 200)) return reply({ ok: true }); // hidden field only robots fill in

  const email = clean(b.email, 200).toLowerCase();
  if (!isEmail(email)) return reply({ error: "Please check your email address." }, 400);

  // The same public access as the website: rules and flood limits in the database apply
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });

  let alert: { subject: string; lines: string[] };
  let thanks: { subject: string; lines: string[] };
  let senderName: string;

  if (b.kind === "gift") {
    const name = oneLine(clean(b.name, 200));
    const amount = Math.round(Number(b.amount) * 100) / 100;
    const currency = b.currency === "USD" ? "USD" : "KES";
    const method = ["mpesa", "bank", "paypal"].includes(String(b.method)) ? String(b.method) : "";
    const reference = oneLine(clean(b.reference, 100)).toUpperCase();
    if (!name) return reply({ error: "Please fill in your name." }, 400);
    if (!(amount > 0 && amount <= 100000000)) return reply({ error: "Please enter a valid amount." }, 400);
    if (!method) return reply({ error: "Please choose how you gave." }, 400);
    const { error } = await db.from("gift_notices").insert({ name, email, amount, currency, method, reference });
    if (error) return reply({ error: /Too many/.test(error.message) ? error.message : "Could not save your gift." }, /Too many/.test(error.message) ? 429 : 500);
    senderName = name;
    alert = {
      subject: `Gift to confirm: ${money(amount, currency)} from ${name}`,
      lines: [
        `<strong>${esc(name)}</strong> (${esc(email)}) says they sent <strong>${esc(money(amount, currency))}</strong> by ${esc(METHOD[method])}${reference ? `, reference <strong>${esc(reference)}</strong>` : ""}.`,
        `Check it has arrived, then confirm it on the dashboard under <strong>Donations → To confirm</strong>. Confirming records the donation and can send them a thank-you email.`,
        `<a href="${SITE}/admin/#/donations" style="color:#2b5577">Open Donations</a>`,
      ],
    };
    thanks = {
      subject: "Thank you for your gift to Namelok Naretoi Home",
      lines: [
        "Hello,",
        `Thank you for letting us know about your gift of <strong>${esc(money(amount, currency))}</strong>. We will check that it has arrived and email you once it is confirmed.`,
        `Your generosity helps disabled children and rescued girls in Narok to be cared for, protected and kept in school.`,
        `If you did not send this, you can ignore this email, or call us on ${PHONE}.`,
        "With thanks,<br>Namelok Naretoi Home",
      ],
    };
  } else if (b.kind === "message") {
    const first_name = oneLine(clean(b.first_name, 100));
    const last_name = oneLine(clean(b.last_name, 100));
    const phone = oneLine(clean(b.phone, 40));
    const reason = oneLine(clean(b.reason, 100));
    const body = clean(b.message, 4800);
    if (!first_name || !body) return reply({ error: "Please fill in your first name, email and message." }, 400);
    const message = (phone ? `Phone: ${phone}\n\n` : "") + body;
    const { error } = await db.from("contact_messages").insert({ first_name, last_name, email, reason, message });
    if (error) return reply({ error: /Too many/.test(error.message) ? error.message : "Could not send your message." }, /Too many/.test(error.message) ? 429 : 500);
    senderName = `${first_name} ${last_name}`.trim();
    alert = {
      subject: `New message${reason ? `: ${reason}` : ""} from ${senderName}`,
      lines: [
        `<strong>${esc(senderName)}</strong> (${esc(email)}${phone ? `, ${esc(phone)}` : ""})${reason ? ` · ${esc(reason)}` : ""}`,
        esc(body).replace(/\n/g, "<br>"),
        `Reply to this email to answer them, or reply from the dashboard's <a href="${SITE}/admin/#/messages" style="color:#2b5577">Messages</a>.`,
      ],
    };
    thanks = {
      subject: "We received your message",
      lines: [
        "Hello,",
        "Thank you for contacting Namelok Naretoi Home. We have received your message and will get back to you soon.",
        `If it is urgent, please call or WhatsApp us on ${PHONE}.`,
        `If you did not write to us, you can ignore this email.`,
        "Warm regards,<br>Namelok Naretoi Home",
      ],
    };
  } else {
    return reply({ error: "Invalid request." }, 400);
  }

  // Saved. Now the emails; if they fail, the message is still on the dashboard.
  const user = Deno.env.get("GMAIL_USER"), pass = Deno.env.get("GMAIL_APP_PASSWORD");
  if (!user || !pass) return reply({ ok: true, emailed: false });
  try {
    const { data } = await db.from("site_settings").select("value").eq("key", "email").maybeSingle();
    const inbox = isEmail(String(data?.value ?? "").trim()) ? String(data!.value).trim() : user;
    const mail = smtp({ auth: { user, pass: pass.replace(/\s+/g, "") } });
    const from = { name: "Namelok Naretoi Home", address: user };
    const a = letter(alert.lines, "Sent from the Namelok website");
    const t = letter(thanks.lines);
    await Promise.allSettled([
      mail.sendMail({ from, to: inbox, replyTo: { name: senderName, address: email }, subject: oneLine(alert.subject).slice(0, 180), html: a.html, text: a.text }),
      mail.sendMail({ from, to: email, replyTo: inbox, subject: thanks.subject, html: t.html, text: t.text }),
    ]).then((r) => r.forEach((x) => x.status === "rejected" && console.error("email failed:", x.reason?.message)));
    return reply({ ok: true, emailed: true });
  } catch (e) {
    console.error("email failed:", (e as Error).message);
    return reply({ ok: true, emailed: false });
  }
});
