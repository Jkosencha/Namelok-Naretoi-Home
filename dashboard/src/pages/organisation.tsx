import { useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { toast } from "sonner"
import { ImagePlusIcon, PlusIcon, PresentationIcon, UserIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ErrorNote, Loading, Page } from "@/components/page"
import { RecordDialog } from "@/components/record-dialog"
import { useDb, useTables } from "@/lib/backend"
import { RESOURCES } from "@/lib/domain"
import { type Row } from "@/lib/format"

// The fields of the profile, in the order they are shown
const SECTIONS: { title: string; help: string; fields: [string, string, ("text" | "long")?, string?][] }[] = [
  { title: "About the organisation", help: "Shown in the pitch deck and handy for proposals.", fields: [
    ["org_name", "Name"], ["tagline", "One-line description", "text", "e.g. Care, protection and opportunity for every child."],
    ["registration", "Registration", "text", "e.g. Community Based Organisation, registration no. …"], ["address", "Address"], ["website", "Website"],
  ] },
  { title: "Mission, vision and values", help: "The same words you would use in a proposal.", fields: [
    ["mission", "Mission", "long"], ["vision", "Vision", "long"], ["values", "Values", "text", "e.g. Dignity · Inclusion · Protection · Education"],
  ] },
  { title: "What we are asking for", help: "The last slide of the pitch deck. Be specific: what the money would do, and how much.", fields: [
    ["funding_ask", "Our ask", "long", "e.g. We are looking for partners to sponsor 20 children's school fees next year (about KES 30,000 per child)…"],
  ] },
]

export function OrganisationPage() {
  const db = useDb()
  const { data, error, reload } = useTables(["org_profile", "board_members"], { org_profile: { order: "key", ascending: true }, board_members: { order: "sort_order", ascending: true } })
  const [v, setV] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [member, setMember] = useState<{ open: boolean; row: Row | null }>({ open: false, row: null })
  const [uploading, setUploading] = useState(false)
  const photo = useRef<HTMLInputElement>(null)
  const saved = Object.fromEntries((data?.org_profile || []).map((r) => [r.key, r.value]))
  useEffect(() => { if (data) setV(Object.fromEntries(data.org_profile.map((r) => [r.key, r.value]))) }, [data])
  useEffect(() => {
    if (!data) return
    db.privateUrls([saved.director_photo_path, ...data.board_members.map((m) => m.photo_path)]).then(setUrls).catch(() => setUrls({}))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, db])
  const changed = Object.keys(v).filter((k) => (v[k] ?? "").trim() !== (saved[k] ?? ""))

  async function save() {
    setSaving(true)
    try {
      for (const k of changed) await db.saveProfile(k, (v[k] ?? "").trim())
      toast.success("Saved"); reload()
    } catch (e) { toast.error("Could not save: " + (e as Error).message) }
    setSaving(false)
  }
  async function uploadPhoto(f?: File) {
    if (!f) return
    if (f.size > 8 * 1024 * 1024) return toast.error("That photo is over 8 MB. Please choose a smaller one.")
    setUploading(true)
    try { await db.saveProfile("director_photo_path", await db.uploadPrivate(f, "organisation")); toast.success("Photo saved"); reload() }
    catch (e) { toast.error("Upload failed: " + (e as Error).message) }
    setUploading(false)
    if (photo.current) photo.current.value = ""
  }

  const field = ([key, text, kind, hint]: [string, string, ("text" | "long")?, string?]) => (
    <div key={key} className={"grid gap-1.5 " + (kind === "long" ? "sm:col-span-2" : "")}>
      <Label htmlFor={"op_" + key}>{text}</Label>
      {kind === "long" ? <Textarea id={"op_" + key} rows={4} value={v[key] ?? ""} placeholder={hint} onChange={(e) => setV((x) => ({ ...x, [key]: e.target.value }))} />
        : <Input id={"op_" + key} value={v[key] ?? ""} placeholder={hint} onChange={(e) => setV((x) => ({ ...x, [key]: e.target.value }))} />}
    </div>
  )

  return (
    <Page title="Organisation" actions={<>
      <Button variant="outline" asChild><Link to="/pitch"><PresentationIcon /> Pitch deck</Link></Button>
      <Button onClick={save} disabled={!data || saving || !changed.length}>{saving ? "Saving…" : changed.length ? "Save changes" : "Saved"}</Button></>}>
      {error ? <ErrorNote message={error} /> : !data ? <Loading /> : (
        <div className="grid max-w-4xl gap-5">
          {SECTIONS.slice(0, 2).map((s) => (
            <Card key={s.title}><CardHeader><CardTitle>{s.title}</CardTitle><CardDescription>{s.help}</CardDescription></CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">{s.fields.map(field)}</CardContent></Card>
          ))}

          <Card>
            <CardHeader><CardTitle>The Director</CardTitle><CardDescription>For the Leadership slide of the pitch deck.</CardDescription></CardHeader>
            <CardContent className="grid gap-5 sm:grid-cols-[160px_1fr]">
              <div className="grid content-start gap-2">
                {urls[saved.director_photo_path] ? <img src={urls[saved.director_photo_path]} alt="" className="aspect-square w-full rounded-xl object-cover" />
                  : <span className="flex aspect-square w-full items-center justify-center rounded-xl bg-muted"><UserIcon className="size-10 text-muted-foreground" /></span>}
                <Button size="sm" variant="outline" disabled={uploading} onClick={() => photo.current?.click()}><ImagePlusIcon /> {uploading ? "Uploading…" : saved.director_photo_path ? "Change photo" : "Add photo"}</Button>
                <input ref={photo} type="file" accept="image/*" hidden onChange={(e) => uploadPhoto(e.target.files?.[0])} />
              </div>
              <div className="grid content-start gap-4 sm:grid-cols-2">
                {field(["director_name", "Name"])}{field(["director_title", "Title"])}
                {field(["director_bio", "Short biography", "long", "Two or three sentences: who she is, how Namelok began, what she does today."])}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Board members</CardTitle><CardDescription>Names, roles and a line about each. Phone numbers and emails stay private.</CardDescription>
              <CardAction><Button size="sm" variant="outline" onClick={() => setMember({ open: true, row: null })}><PlusIcon /> Add member</Button></CardAction></CardHeader>
            <CardContent>
              {data.board_members.length ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {data.board_members.map((m) => (
                    <button key={m.id} type="button" onClick={() => setMember({ open: true, row: m })} className="flex items-start gap-3 rounded-lg border p-3 text-left hover:bg-muted/60">
                      {urls[m.photo_path] ? <img src={urls[m.photo_path]} alt="" className="size-12 shrink-0 rounded-full object-cover" />
                        : <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold">{m.full_name.split(" ").map((w: string) => w[0]).slice(0, 2).join("")}</span>}
                      <span className="min-w-0"><span className="block font-medium">{m.full_name}</span><span className="block text-sm text-muted-foreground">{m.role}</span>
                        {m.about && <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{m.about}</span>}</span>
                    </button>
                  ))}
                </div>
              ) : <p className="text-sm text-muted-foreground">No board members yet.</p>}
            </CardContent>
          </Card>

          {SECTIONS.slice(2).map((s) => (
            <Card key={s.title}><CardHeader><CardTitle>{s.title}</CardTitle><CardDescription>{s.help}</CardDescription></CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">{s.fields.map(field)}</CardContent></Card>
          ))}
          <p className="text-sm text-muted-foreground">The year founded, the website's numbers, phone, email and payment details are kept under <Link to="/settings" className="font-medium text-foreground underline underline-offset-2">Stats &amp; details</Link>.</p>
        </div>
      )}
      <RecordDialog resource={RESOURCES.board_members} row={member.row} open={member.open} onOpenChange={(o) => setMember((x) => ({ ...x, open: o }))}
        onRemoved={(m) => db.removePrivate(m.photo_path).catch(() => {})} onSaved={() => reload()} />
    </Page>
  )
}
