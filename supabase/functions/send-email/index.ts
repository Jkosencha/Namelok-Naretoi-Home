// Emails sent from the dashboard. Runs on Supabase (Edge Functions). Only a signed-in admin can call it.
//
//   POST { action: "reply",  message_id, subject, body }  → answers a website message, keeps the reply
//                                                           with it and marks the message "replied"
//   POST { action: "thanks", donation_id }                → thanks the donor for a gift, with its details,
//                                                           and notes when the thank-you went
//
// Everything is read and saved as the signed-in admin, so the usual rules and audit trail apply.
// Emails go through Gmail, with the same secrets as the "site-message" function:
//   GMAIL_USER, GMAIL_APP_PASSWORD   (Supabase → Edge Functions → Secrets)
//
// Deploy: Supabase → Edge Functions → Deploy a new function → name it "send-email" → paste this
// file → Deploy. Leave "Verify JWT" ON.

import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

// Gmail by default. After moving to Namelok's own domain, set SMTP_HOST (and SMTP_PORT) to that
// email provider's server, with GMAIL_USER / GMAIL_APP_PASSWORD as its login; nothing else changes.
const smtp = (o: { auth: { user: string; pass: string } }) => {
  const port = Number(Deno.env.get("SMTP_PORT") || 465);
  return nodemailer.createTransport({ host: Deno.env.get("SMTP_HOST") || "smtp.gmail.com", port, secure: port === 465, ...o });
};

const ALLOWED = [/^https:\/\/namelok-naretoi-home\.netlify\.app$/, /^https:\/\/[a-z0-9-]+--namelok-naretoi-home\.netlify\.app$/,
  /^https:\/\/(www\.)?nameloknaretoi(home)?\.(org|or\.ke)$/, /^http:\/\/localhost(:\d+)?$/];
const PHONE = "0722 537 380";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();
const isEmail = (s: string) => /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/.test(s);
const money = (n: number, c: string) => `${c} ${Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const longDate = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const METHOD: Record<string, string> = { mpesa: "M-Pesa", bank: "Bank transfer", paypal: "PayPal", cash: "Cash", in_kind: "In kind" };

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
    "Access-Control-Allow-Origin": ALLOWED.some((re) => re.test(origin)) ? origin : "https://namelok-naretoi-home.netlify.app",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (origin && !ALLOWED.some((re) => re.test(origin))) return reply({ error: "Not allowed from this website." }, 403);
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);

  // Who is asking? Their session, and they must be on the admin list.
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false },
  });
  const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: "Please sign in again." }, 401);
  const { data: isAdmin } = await db.rpc("is_admin");
  if (isAdmin !== true) return reply({ error: "Only admins can send emails." }, 403);

  const gmail = Deno.env.get("GMAIL_USER"), pass = Deno.env.get("GMAIL_APP_PASSWORD");
  if (!gmail || !pass) return reply({ error: "Email isn't set up yet: add GMAIL_USER and GMAIL_APP_PASSWORD in Supabase → Edge Functions → Secrets." }, 503);
  const mail = smtp({ auth: { user: gmail, pass: pass.replace(/\s+/g, "") } });
  const from = { name: "Namelok Naretoi Home", address: gmail };
  const send = async (to: string, subject: string, lines: string[]) => {
    const l = letter(lines);
    await mail.sendMail({ from, to, subject: oneLine(subject).slice(0, 180), html: l.html, text: l.text });
  };

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }

  try {
    // Answer a message from the website
    if (b.action === "reply") {
      const subject = oneLine(String(b.subject ?? "")).slice(0, 200) || "Re: your message to Namelok Naretoi Home";
      const body = String(b.body ?? "").trim().slice(0, 10000);
      if (!body) return reply({ error: "Write your reply first." }, 400);
      const { data: m, error } = await db.from("contact_messages").select("id, email, message, created_at").eq("id", String(b.message_id ?? "")).maybeSingle();
      if (error || !m) return reply({ error: "Message not found." }, 404);
      if (!isEmail(m.email)) return reply({ error: "This message has no valid email address to reply to." }, 400);
      const quoted = esc(String(m.message).slice(0, 1500)).replace(/\n/g, "<br>");
      await send(m.email, subject, [
        esc(body).replace(/\n/g, "<br>"),
        `<span style="color:#5b6b78;font-size:13px">On ${esc(longDate(String(m.created_at).slice(0, 10)))} you wrote:<br>${quoted}</span>`,
      ]);
      const { error: saveError } = await db.from("message_replies").insert({ message_id: m.id, subject, body });
      await db.from("contact_messages").update({ status: "replied" }).eq("id", m.id);
      return reply({ ok: true, saved: !saveError });
    }

    // Thank a donor for a gift
    if (b.action === "thanks") {
      const { data: d, error } = await db.from("donations")
        .select("id, donor_id, donor_name, amount, currency, original_amount, method, reference, received_on, purpose")
        .eq("id", String(b.donation_id ?? "")).maybeSingle();
      if (error || !d) return reply({ error: "Donation not found." }, 404);
      let to = "";
      if (d.donor_id) to = String((await db.from("donors").select("email").eq("id", d.donor_id).maybeSingle()).data?.email ?? "").trim();
      if (!isEmail(to)) to = String((await db.from("gift_notices").select("email").eq("donation_id", d.id).maybeSingle()).data?.email ?? "").trim();
      if (!isEmail(to)) return reply({ error: "There's no email address for this donor. Add one on their donor page first." }, 400);
      const { data: p } = await db.from("org_profile").select("key, value").in("key", ["director_name", "director_title"]);
      const prof = Object.fromEntries((p ?? []).map((r) => [r.key, r.value]));
      const signer = prof.director_name ? `${esc(prof.director_name)}${prof.director_title ? `<br>${esc(prof.director_title)}` : ""}<br>Namelok Naretoi Home` : "Namelok Naretoi Home";
      const gift = d.currency !== "KES" && d.original_amount != null ? money(d.original_amount, d.currency) : money(d.amount, "KES");
      const name = oneLine(String(d.donor_name || "")).slice(0, 120);
      await send(to, "Thank you for your gift to Namelok Naretoi Home", [
        `Dear ${esc(name || "friend")},`,
        `Thank you for your generous gift of <strong>${esc(gift)}</strong>, received on ${esc(longDate(d.received_on))}. It has arrived safely.`,
        `Your support helps disabled children and rescued girls in Narok to be cared for, protected and kept in school.${d.purpose ? ` Your gift will go to <strong>${esc(d.purpose)}</strong>.` : ""}`,
        `<span style="color:#5b6b78;font-size:13px"><strong>Receipt</strong><br>Amount: ${esc(gift)}${d.currency !== "KES" ? ` (KES ${esc(Number(d.amount).toLocaleString("en-US"))} received)` : ""}<br>Date received: ${esc(longDate(d.received_on))}<br>Method: ${esc(METHOD[d.method] ?? d.method)}${d.reference ? `<br>Reference: ${esc(d.reference)}` : ""}</span>`,
        `With heartfelt thanks,<br>${signer}`,
      ]);
      await db.from("donations").update({ thanked_at: new Date().toISOString() }).eq("id", d.id);
      return reply({ ok: true });
    }

    return reply({ error: "Invalid request." }, 400);
  } catch (e) {
    const msg = (e as Error).message || "";
    return reply({ error: /Invalid login|Username and Password|535/i.test(msg) ? "Gmail refused the login. Check GMAIL_USER and GMAIL_APP_PASSWORD in Supabase." : "The email could not be sent: " + msg }, 502);
  }
});
