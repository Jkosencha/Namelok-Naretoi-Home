import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { CornerUpLeftIcon, MailIcon, SendIcon, UserPlusIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ErrorNote, Loading, Page } from "@/components/page"
import { RecordDialog, SelectField } from "@/components/record-dialog"
import { useDb, useTables } from "@/lib/backend"
import { RESOURCES } from "@/lib/domain"
import { capital, fmtDate, friendly, type Row } from "@/lib/format"

export function MessagesPage() {
  const db = useDb()
  const { data, error, reload } = useTables(["contact_messages"])
  const [tab, setTab] = useState("inbox")
  const [volunteer, setVolunteer] = useState<Row | null>(null)
  const [replyTo, setReplyTo] = useState<Row | null>(null)
  // Replies sent from here (loaded on their own, so this page still works before the database update)
  const [replies, setReplies] = useState<Row[]>([])
  const loadReplies = useCallback(() => db.list("message_replies", { order: "created_at", ascending: true }).then(setReplies, () => setReplies([])), [db])
  useEffect(() => { loadReplies() }, [loadReplies])
  const rows = (data?.contact_messages || []).filter((m) => tab === "all" || (tab === "archived" ? m.status === "archived" : m.status !== "archived"))
  return (
    <Page title="Messages">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList><TabsTrigger value="inbox">Inbox</TabsTrigger><TabsTrigger value="archived">Archived</TabsTrigger><TabsTrigger value="all">All</TabsTrigger></TabsList>
      </Tabs>
      {error ? <ErrorNote message={error} /> : !data ? <Loading /> : rows.length ? (
        <div className="grid gap-3">
          {rows.map((m) => (
            <Card key={m.id} className={m.status === "new" ? "border-l-4 border-l-chart-2" : ""}>
              <CardContent className="grid gap-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div><p className="font-semibold">{`${m.first_name} ${m.last_name}`.trim()}</p><a href={`mailto:${m.email}`} className="text-sm text-primary underline-offset-4 hover:underline">{m.email}</a></div>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">{m.reason && <Badge variant="secondary">{m.reason}</Badge>}{fmtDate(m.created_at)}</div>
                </div>
                <p className="whitespace-pre-wrap text-sm leading-relaxed">{m.message}</p>
                {replies.filter((r) => r.message_id === m.id).map((r) => (
                  <div key={r.id} className="grid gap-1 rounded-lg bg-background/70 px-3 py-2.5 text-sm">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><CornerUpLeftIcon className="size-3.5" /> You replied on {fmtDate(r.created_at)}</p>
                    <p className="whitespace-pre-wrap leading-relaxed">{r.body}</p>
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-36"><SelectField value={m.status} options={["new", "read", "replied", "archived"].map((s) => ({ value: s, label: capital(s) }))}
                    onChange={async (v) => { try { await db.update("contact_messages", m.id, { status: v }); toast.success("Status updated"); reload() } catch (e) { toast.error((e as Error).message) } }} /></div>
                  {/volunteer/i.test(m.reason) && <Button variant="outline" size="sm" onClick={() => setVolunteer({ name: `${m.first_name} ${m.last_name}`.trim(), email: m.email, notes: m.message })}><UserPlusIcon /> Add as volunteer</Button>}
                  <Button size="sm" onClick={() => setReplyTo(m)}><SendIcon /> Reply</Button>
                  <Button size="sm" variant="ghost" asChild><a href={`mailto:${m.email}?subject=${encodeURIComponent("Re: your message to Namelok Naretoi Home")}`} title="Write the reply in your own email app instead"><MailIcon /> Use my email app</a></Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : <Card className="py-14 text-center text-sm text-muted-foreground">No messages here.</Card>}
      <ReplyDialog message={replyTo} onOpenChange={(o) => !o && setReplyTo(null)} onSent={() => { loadReplies(); reload() }} />
      <RecordDialog resource={RESOURCES.volunteers} row={null} open={!!volunteer} initial={volunteer || undefined} onOpenChange={(o) => !o && setVolunteer(null)} onSaved={() => toast.success("Saved to Volunteers")} />
    </Page>
  )
}

// Answer a website message by email, from Namelok's address (supabase/functions/send-email)
function ReplyDialog({ message, onOpenChange, onSent }: { message: Row | null; onOpenChange: (o: boolean) => void; onSent: () => void }) {
  const db = useDb()
  const [subject, setSubject] = useState(""), [body, setBody] = useState("")
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!message) return
    setErr("")
    setSubject(message.reason ? `Re: ${message.reason}` : "Re: your message to Namelok Naretoi Home")
    setBody(`Dear ${message.first_name},\n\n\n\nKind regards,\nNamelok Naretoi Home`)
  }, [message])
  async function send(e: React.FormEvent) {
    e.preventDefault(); setErr("")
    if (!body.trim()) return setErr("Write your reply first.")
    setBusy(true)
    try {
      await db.sendEmail({ action: "reply", message_id: message!.id, subject: subject.trim(), body: body.trim() })
      toast.success(`Reply sent to ${message!.email}${db.demo ? " (demo: no email is really sent)" : ""}`)
      onOpenChange(false); onSent()
    } catch (ex) { setErr(friendly((ex as Error).message)) }
    setBusy(false)
  }
  return (
    <Dialog open={!!message} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        {message && (
          <form onSubmit={send} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Reply to {`${message.first_name} ${message.last_name}`.trim()}</DialogTitle>
              <DialogDescription>Sent to {message.email} from Namelok's email. Their message is quoted below your reply.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-1.5"><Label htmlFor="rp_subject">Subject</Label><Input id="rp_subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} /></div>
            <div className="grid gap-1.5"><Label htmlFor="rp_body">Your reply</Label><Textarea id="rp_body" rows={9} value={body} onChange={(e) => setBody(e.target.value)} maxLength={10000} /></div>
            {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="submit" disabled={busy}><SendIcon /> {busy ? "Sending…" : "Send reply"}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
