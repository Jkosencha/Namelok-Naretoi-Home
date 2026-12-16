import { useEffect, useState } from "react"
import { toast } from "sonner"
import { CheckIcon, MailCheckIcon, MailIcon, XIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useDb } from "@/lib/backend"
import { label, METHODS } from "@/lib/domain"
import { cash, fmtDate, friendly, rate, today, type Row } from "@/lib/format"
import { lastRate } from "@/lib/funds"

const round2 = (n: number) => Math.round(n * 100) / 100

// Gifts donors said they sent from the website's Donate page, waiting for someone to check they arrived
export function GiftsToConfirm({ notices, donations, onChanged }: { notices: Row[]; donations: Row[]; onChanged: () => void }) {
  const db = useDb()
  const [open, setOpen] = useState<Row | null>(null)
  const pending = notices.filter((n) => n.status === "pending")
  if (!pending.length) return null

  async function notReceived(n: Row) {
    try {
      await db.update("gift_notices", n.id, { status: "not_received" })
      onChanged()
      toast(`Marked as not received: ${cash(n.amount, n.currency)} from ${n.name}`, {
        action: { label: "Undo", onClick: async () => { await db.update("gift_notices", n.id, { status: "pending" }); onChanged() } },
      })
    } catch (e) { toast.error("Could not save: " + friendly((e as Error).message)) }
  }

  return (
    <Card className="gap-3 border-l-4 border-l-chart-3">
      <CardHeader>
        <CardTitle>Gifts to confirm <Badge variant="secondary" className="ml-1 align-middle">{pending.length}</Badge></CardTitle>
        <CardDescription>Donors said they sent these from the website. Check each one has arrived in the account, then confirm it to record the donation.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2">
        {pending.map((n) => (
          <div key={n.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-background/70 px-3 py-2.5">
            <div className="min-w-44 flex-1">
              <p className="font-medium">{n.name}</p>
              <p className="text-xs text-muted-foreground">{n.email} · sent {fmtDate(n.created_at)}</p>
            </div>
            <div className="min-w-36">
              <p className="font-semibold tabular-nums">{cash(n.amount, n.currency)}</p>
              <p className="text-xs text-muted-foreground">{label(METHODS, n.method)}{n.reference ? ` · ${n.reference}` : ""}</p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => notReceived(n)}><XIcon /> Not received</Button>
              <Button size="sm" onClick={() => setOpen(n)}><CheckIcon /> Confirm</Button>
            </div>
          </div>
        ))}
      </CardContent>
      <ConfirmGiftDialog notice={open} donations={donations} onOpenChange={(o) => !o && setOpen(null)} onDone={onChanged} />
    </Card>
  )
}

// Confirm one gift: what arrived in KES (and the rate, for dollars), then record it and thank the donor
function ConfirmGiftDialog({ notice, donations, onOpenChange, onDone }: { notice: Row | null; donations: Row[]; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const db = useDb()
  const [v, setV] = useState<Row>({})
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false)
  const foreign = !!notice && notice.currency !== "KES"
  const suggested = foreign ? lastRate(donations, notice!.currency) : null
  const purposes = [...new Set(donations.map((d) => d.purpose).filter(Boolean))].slice(0, 30)

  useEffect(() => {
    if (!notice) return
    setErr("")
    const r = foreign ? suggested?.exchange_rate ?? "" : ""
    setV({ received_on: today(), rate: r, kes: foreign ? (r ? Math.round(notice.amount * Number(r)) : "") : notice.amount, purpose: "", thank: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notice])
  const set = (patch: Row) => setV((x) => ({ ...x, ...patch }))
  const onRate = (r: string) => set({ rate: r, kes: r ? Math.round(notice!.amount * Number(r)) : v.kes })
  const onKes = (kes: string) => set({ kes, rate: kes ? round2(Number(kes) / Number(notice!.amount)) : v.rate })

  async function confirm(e: React.FormEvent) {
    e.preventDefault(); setErr("")
    if (!(Number(v.kes) > 0)) return setErr("Enter the amount that arrived, in KES.")
    if (foreign && !(Number(v.rate) > 0)) return setErr("Enter the exchange rate used.")
    setBusy(true)
    try {
      const id = await db.confirmGift(notice!.id, Number(v.kes), foreign ? Number(v.rate) : null, v.received_on, String(v.purpose).trim())
      onDone(); onOpenChange(false)
      if (v.thank) {
        try {
          await db.sendEmail({ action: "thanks", donation_id: id })
          toast.success(`Recorded, and ${notice!.name} was emailed a thank-you${db.demo ? " (demo: no email is really sent)" : ""}`)
          onDone()
        } catch (ex) { toast.warning(`Recorded. The thank-you email was not sent: ${(ex as Error).message}`) }
      } else toast.success(`Gift from ${notice!.name} recorded under Donations`)
    } catch (ex) { setErr("Could not confirm: " + friendly((ex as Error).message)) }
    setBusy(false)
  }

  return (
    <Dialog open={!!notice} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {notice && (
          <form onSubmit={confirm} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Confirm {cash(notice.amount, notice.currency)} from {notice.name}</DialogTitle>
              <DialogDescription>{label(METHODS, notice.method)}{notice.reference ? `, code ${notice.reference}` : ""}. Sent {fmtDate(notice.created_at)}. Only confirm once you can see it in the account.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-1.5"><Label htmlFor="cg_date">Date it arrived</Label><Input id="cg_date" type="date" required value={v.received_on ?? ""} onChange={(e) => set({ received_on: e.target.value })} /></div>
            {foreign ? (
              <div className="grid gap-3 rounded-lg bg-muted/60 p-3.5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="grid gap-1.5"><Label htmlFor="cg_rate">Rate (KES per {notice.currency})</Label><Input id="cg_rate" type="number" min={0} step="any" value={v.rate ?? ""} onChange={(e) => onRate(e.target.value)} placeholder="129.50" /></div>
                  <div className="grid gap-1.5"><Label htmlFor="cg_kes">Arrived (KES)</Label><Input id="cg_kes" type="number" min={0} step="any" value={v.kes ?? ""} onChange={(e) => onKes(e.target.value)} className="font-medium" /></div>
                </div>
                <p className="text-xs text-muted-foreground">{suggested ? `Last ${notice.currency} rate used: ${rate(suggested.exchange_rate)} on ${fmtDate(suggested.received_on)}. ` : ""}If the bank took charges, type the KES actually credited.</p>
              </div>
            ) : (
              <div className="grid gap-1.5"><Label htmlFor="cg_kes">Amount that arrived (KES)</Label><Input id="cg_kes" type="number" min={0} step="any" value={v.kes ?? ""} onChange={(e) => set({ kes: e.target.value })} /></div>
            )}
            <div className="grid gap-1.5"><Label htmlFor="cg_purpose">Purpose (optional)</Label>
              <Input id="cg_purpose" list="cg_purposes" value={v.purpose ?? ""} onChange={(e) => set({ purpose: e.target.value })} placeholder="e.g. School fees, Medical, General" />
              <datalist id="cg_purposes">{purposes.map((p) => <option key={p} value={p} />)}</datalist></div>
            <label className="flex items-start gap-2.5 text-sm">
              <Checkbox checked={!!v.thank} onCheckedChange={(c) => set({ thank: c === true })} className="mt-0.5" />
              <span>Email {notice.email} a thank-you with a receipt</span>
            </label>
            {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? "Confirming…" : "Confirm and record"}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

// Thank a donor for a recorded gift, by email (shows when one was already sent)
export function ThankYouButton({ donation, onSent }: { donation: Row; onSent?: () => void }) {
  const db = useDb()
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState<string | null>(donation.thanked_at ?? null)
  useEffect(() => setSent(donation.thanked_at ?? null), [donation])
  async function send() {
    setBusy(true)
    try {
      await db.sendEmail({ action: "thanks", donation_id: donation.id })
      setSent(new Date().toISOString())
      toast.success(`Thank-you emailed to ${donation.donor_name || "the donor"}${db.demo ? " (demo: no email is really sent)" : ""}`)
      onSent?.()
    } catch (e) { toast.error((e as Error).message) }
    setBusy(false)
  }
  return (
    <Button type="button" variant="outline" onClick={send} disabled={busy} title={sent ? `Thank-you sent ${fmtDate(sent)}. Click to send it again.` : "Email the donor a thank-you with a receipt"}>
      {sent ? <MailCheckIcon /> : <MailIcon />}{busy ? "Sending…" : sent ? `Thanked ${fmtDate(sent)}` : "Send thank-you"}
    </Button>
  )
}
