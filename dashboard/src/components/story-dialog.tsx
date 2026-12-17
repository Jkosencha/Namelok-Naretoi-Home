import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { ImagePlusIcon, Trash2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { SelectField } from "@/components/record-dialog"
import { useDb } from "@/lib/backend"
import { storyCategoryFor } from "@/lib/domain"
import { age, friendly, siteImg, type Row } from "@/lib/format"

// A web address from the title: "Running Toward School" → "running-toward-school"
const slugify = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "story"

export const STORY_CATEGORIES = [{ value: "rescue", label: "Rescue" }, { value: "disability", label: "Disability" }, { value: "education", label: "Education" }, { value: "community", label: "Community" }]

const defaultsFor = (c?: Row) => c
  ? { child_name: c.first_name, age: age(c.date_of_birth) === "" ? "" : String(age(c.date_of_birth)), category: storyCategoryFor(c.category) }
  : { child_name: "", age: "", category: "community" }

type Photo = { path: string; title: string; src: string }

// One editor for every story, used on a child's page and on the Stories page.
// `child` fixes the story to that child; otherwise `kids` lets the writer choose one (or none).
export function StoryDialog({ open, row, child, kids, onOpenChange, onSaved }: {
  open: boolean; row: Row | null; child?: Row | null; kids?: Row[]; onOpenChange: (o: boolean) => void; onSaved: () => void
}) {
  const db = useDb()
  const [v, setV] = useState<Row>({})
  const [cid, setCid] = useState("")
  const [photos, setPhotos] = useState<Photo[]>([])
  const [busy, setBusy] = useState(false), [photoBusy, setPhotoBusy] = useState(false), [err, setErr] = useState(""), [confirm, setConfirm] = useState(false), [picking, setPicking] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  const chosen = useMemo(() => child || kids?.find((k) => k.id === cid), [child, kids, cid])

  useEffect(() => {
    if (!open) return
    setErr(""); setPicking(false)
    const id = child?.id || row?.child_id || ""
    setCid(id)
    const c = child || kids?.find((k) => k.id === id)
    setV(row ? { ...row } : { title: "", ...defaultsFor(c), summary: "", body: "", image_url: "", featured: false, published: false })
  }, [open, row, child, kids])

  // The chosen child's private photos, to pick a story photo from
  useEffect(() => {
    let live = true
    setPhotos([])
    if (!open || !chosen) return
    ;(async () => {
      const extra = await db.list("child_photos", { eq: { child_id: chosen.id }, order: "taken_on", ascending: true })
      const list = ([[chosen.photo_path, "Now"], [chosen.arrival_photo_path, "When they came"], ...extra.map((p) => [p.path, p.caption || "Photo"])] as string[][]).filter(([p]) => p)
      const urls = await db.privateUrls(list.map(([p]) => p))
      if (live) setPhotos(list.filter(([p]) => urls[p]).map(([path, title]) => ({ path, title, src: urls[path] })))
    })().catch(() => {})
    return () => { live = false }
  }, [open, chosen, db])

  const set = (p: Row) => setV((x) => ({ ...x, ...p }))
  function pickChild(id: string) {
    setCid(id); setPicking(false)
    if (!row) set(defaultsFor(kids?.find((k) => k.id === id)))
  }

  async function choosePhoto(path: string) {
    setPhotoBusy(true)
    try { set({ image_url: await db.publishPrivatePhoto(path) }); setPicking(false); toast.success("Photo added to the story") }
    catch (e) { toast.error("Could not use that photo: " + (e as Error).message) }
    setPhotoBusy(false)
  }
  async function upload(f?: File) {
    if (!f) return
    if (f.size > 8 * 1024 * 1024) return toast.error("That photo is over 8 MB. Please choose a smaller one.")
    setPhotoBusy(true)
    try { set({ image_url: await db.uploadPublic(f) }) } catch (e) { toast.error("Upload failed: " + (e as Error).message) }
    setPhotoBusy(false)
    if (file.current) file.current.value = ""
  }

  async function save(publish?: boolean) {
    setErr("")
    if (!v.title?.trim()) return setErr("Give the story a title.")
    setBusy(true)
    try {
      const order = Number(v.sort_order)
      const data: Row = { title: v.title.trim(), child_name: (v.child_name || "").trim(), age: String(v.age ?? "").trim(), category: v.category || "rescue", summary: (v.summary || "").trim(),
        body: (v.body || "").trim(), image_url: v.image_url || "", featured: !!v.featured, published: publish ?? !!v.published, child_id: chosen?.id || null,
        sort_order: Number.isFinite(order) ? Math.trunc(order) : 0 }
      if (row) await db.update("stories", row.id, data)
      else {
        // A web address no other story uses
        const taken = new Set((await db.list("stories")).map((x) => x.slug))
        let slug = slugify(data.title), n = 2
        while (taken.has(slug)) slug = `${slugify(data.title)}-${n++}`
        await db.insert("stories", { ...data, slug })
      }
      toast.success(data.published ? "Saved and published on the website" : "Saved as a draft")
      onOpenChange(false); onSaved()
    } catch (e) { setErr("Could not save: " + friendly((e as Error).message)) }
    setBusy(false)
  }

  const who = chosen?.first_name || "the child"
  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <form onSubmit={(e) => { e.preventDefault(); save() }} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{row ? "Edit story" : child ? `${child.first_name}'s story` : "New story"}</DialogTitle>
              <DialogDescription>For the Stories page of the website. It stays a private draft until you publish it.</DialogDescription>
            </DialogHeader>
            {!child && kids && (
              <div className="grid gap-1.5"><Label htmlFor="st_child">About which child (private)</Label>
                <SelectField id="st_child" value={cid} onChange={pickChild}
                  options={[{ value: "", label: "Not about one child" }, ...kids.map((k) => ({ value: k.id, label: `${k.first_name} ${k.last_name}`.trim() }))]} />
                <p className="text-xs text-muted-foreground">Links the story to the child's page. Never shown on the website.</p></div>
            )}
            <div className="grid gap-1.5"><Label htmlFor="st_title">Title</Label><Input id="st_title" value={v.title ?? ""} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. From Risk to Resilience" autoFocus={!row && !!child} /></div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="grid gap-1.5"><Label htmlFor="st_name">Name shown</Label><Input id="st_name" value={v.child_name ?? ""} onChange={(e) => set({ child_name: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor="st_age">Age shown</Label><Input id="st_age" value={v.age ?? ""} onChange={(e) => set({ age: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor="st_cat">Category</Label><SelectField id="st_cat" value={v.category ?? "rescue"} onChange={(c) => set({ category: c })} options={STORY_CATEGORIES} /></div>
            </div>
            <p className="-mt-2 text-xs text-muted-foreground">To protect {who}, use only a first name or a changed name, and leave out where they live and anything about their case.</p>

            <div className="grid gap-1.5">
              <Label>Photo</Label>
              <div className="flex flex-wrap items-center gap-3">
                {v.image_url ? <img src={siteImg(v.image_url)} alt="" className="h-20 w-28 rounded-md object-cover" /> : <span className="flex h-20 w-28 items-center justify-center rounded-md bg-muted text-xs text-muted-foreground">No photo</span>}
                <div className="flex flex-wrap gap-2">
                  {photos.length > 0 && <Button type="button" size="sm" variant="outline" disabled={photoBusy} onClick={() => setPicking((x) => !x)}><ImagePlusIcon /> Use a photo of {who}</Button>}
                  <Button type="button" size="sm" variant="outline" disabled={photoBusy} onClick={() => file.current?.click()}>{photoBusy ? "Working…" : "Upload a photo"}</Button>
                  {v.image_url && <Button type="button" size="sm" variant="ghost" onClick={() => set({ image_url: "" })}>Remove</Button>}
                </div>
                <input ref={file} type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files?.[0])} />
              </div>
              {picking && (
                <div className="grid gap-2 rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">A copy of the photo you choose becomes public with the story. The original stays private in {who}'s record.</p>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {photos.map((ph) => (
                      <button key={ph.path} type="button" disabled={photoBusy} onClick={() => choosePhoto(ph.path)} className="grid gap-1 rounded-md text-left focus-visible:outline-2 focus-visible:outline-ring">
                        <img src={ph.src} alt="" className="aspect-square w-full rounded-md object-cover hover:opacity-80" /><span className="truncate text-xs">{ph.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="grid gap-1.5"><Label htmlFor="st_summary">Short summary</Label><Textarea id="st_summary" rows={2} value={v.summary ?? ""} onChange={(e) => set({ summary: e.target.value })} placeholder="One or two sentences for the story card" /></div>
            <div className="grid gap-1.5"><Label htmlFor="st_body">The story</Label><Textarea id="st_body" rows={10} value={v.body ?? ""} onChange={(e) => set({ body: e.target.value })} />
              <p className="text-xs text-muted-foreground">Leave a blank line between paragraphs.</p></div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2.5 text-sm font-medium"><Checkbox checked={!!v.featured} onCheckedChange={(c) => set({ featured: c === true })} /> Feature at the top of the Stories page</label>
              <div className="flex items-center gap-2"><Label htmlFor="st_order" className="text-sm font-normal text-muted-foreground">Order</Label>
                <Input id="st_order" type="number" className="w-20" value={v.sort_order ?? 0} onChange={(e) => set({ sort_order: e.target.value })} /></div>
            </div>
            {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
            <DialogFooter className="gap-2 sm:justify-between">
              {row ? <Button type="button" variant="ghost" className="text-destructive" onClick={() => setConfirm(true)}><Trash2Icon /> Delete</Button> : <span />}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                {v.published ? <Button type="button" variant="outline" disabled={busy} onClick={() => save(false)}>Take off the website</Button>
                  : <Button type="submit" variant="outline" disabled={busy}>Save draft</Button>}
                <Button type="button" disabled={busy} onClick={() => save(true)}>{busy ? "Saving…" : v.published ? "Save" : "Publish"}</Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete this story?</AlertDialogTitle><AlertDialogDescription>It is removed from the website too. This cannot be undone.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" onClick={async () => {
              try { await db.remove("stories", row!.id); toast.success("Story deleted"); setConfirm(false); onOpenChange(false); onSaved() } catch (e) { toast.error("Could not delete: " + (e as Error).message) }
            }}>Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
