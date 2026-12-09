import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { DownloadIcon, EyeIcon, FileIcon, FileSpreadsheetIcon, FileTextIcon, FolderOpenIcon, ImageIcon, PencilIcon, Trash2Icon, UploadIcon, XIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { SearchBox } from "@/components/bits"
import { ErrorNote, Loading, Page } from "@/components/page"
import { SearchSelect } from "@/components/pickers"
import { SelectField } from "@/components/record-dialog"
import { useDb, useTables } from "@/lib/backend"
import { DOC_CATEGORY, label, lookupLabel, MONTHS } from "@/lib/domain"
import { friendly, type Row } from "@/lib/format"

const MAX_MB = 20
// What the private documents folder accepts (it checks again on upload)
const ACCEPT = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.jpg,.jpeg,.png,.webp,.heic"
const allowed = (name: string) => ACCEPT.split(",").some((ext) => name.toLowerCase().endsWith(ext))
const size = (n?: number | null) => (!n ? "" : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
const titleFrom = (file: string) => file.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().replace(/^./, (c) => c.toUpperCase())
const periodLabel = (d: Row) => (d.doc_month ? `${MONTHS[d.doc_month - 1]} ${d.doc_year}` : `${d.doc_year} (whole year)`)

function FileBadge({ name }: { name: string }) {
  const ext = (name.split(".").pop() || "").toLowerCase()
  const [Icon, color] = ext === "pdf" ? [FileTextIcon, "var(--chart-4)"] : ["xls", "xlsx"].includes(ext) ? [FileSpreadsheetIcon, "var(--chart-2)"]
    : ["doc", "docx", "odt"].includes(ext) ? [FileTextIcon, "var(--chart-1)"] : ["jpg", "jpeg", "png", "webp", "heic"].includes(ext) ? [ImageIcon, "var(--chart-3)"] : [FileIcon, "var(--muted-foreground)"]
  return (
    <span className="relative flex size-11 shrink-0 items-center justify-center rounded-lg" style={{ background: `color-mix(in srgb, ${color} 13%, transparent)`, color }}>
      <Icon className="size-5" />
      <span className="absolute -bottom-1 rounded bg-card px-1 text-[9px] font-bold uppercase leading-tight ring-1 ring-border">{ext.slice(0, 4)}</span>
    </span>
  )
}

export function DocumentsPage() {
  const db = useDb()
  const { data, error, reload } = useTables(["documents", "donors"], { documents: { order: "created_at" } })
  const [q, setQ] = useState(""), [cat, setCat] = useState(""), [year, setYear] = useState(""), [funder, setFunder] = useState("all")
  const [uploading, setUploading] = useState(false)
  const [edit, setEdit] = useState<Row | null>(null)
  const docs = useMemo(() => data?.documents || [], [data])
  const donorName = (id?: string) => (id ? data?.donors.find((d) => d.id === id)?.name || "" : "")
  const years = useMemo(() => [...new Set(docs.map((d) => d.doc_year))].sort((a, b) => b - a), [docs])
  const base = docs.filter((d) => (!year || d.doc_year === Number(year)) && (funder === "all" || (funder === "" ? !d.donor_id : d.donor_id === funder)) &&
    (!q || [d.title, d.file_name, d.notes, donorName(d.donor_id), label(DOC_CATEGORY, d.category)].join(" ").toLowerCase().includes(q.toLowerCase())))
  const shown = base.filter((d) => !cat || d.category === cat)
  // Newest period first; a whole-year document sits after that year's months
  const byPeriod = new Map<string, Row[]>()
  for (const d of [...shown].sort((a, b) => b.doc_year - a.doc_year || (b.doc_month || 0) - (a.doc_month || 0) || (a.title < b.title ? -1 : 1))) {
    const k = periodLabel(d); byPeriod.set(k, [...(byPeriod.get(k) || []), d])
  }
  const groups = [...byPeriod.entries()]

  async function open(d: Row, download: boolean) {
    if (!d.file_path) return toast.message("This demo document has no file attached.")
    try {
      const url = await db.documentUrl(d.file_path, download ? d.file_name || d.title : undefined)
      window.open(url, "_blank", "noopener")
    } catch (e) { toast.error("Could not open the file: " + (e as Error).message) }
  }

  const funderOptions = [{ value: "all", label: "All funders" }, { value: "", label: "Not for a funder" },
    ...[...new Set(docs.map((d) => d.donor_id).filter(Boolean))].map((id) => ({ value: id, label: donorName(id) })).sort((a, b) => a.label.localeCompare(b.label))]

  return (
    <Page title="Documents" actions={<Button onClick={() => setUploading(true)}><UploadIcon /> Upload documents</Button>}>
      {error ? <ErrorNote message={error} /> : !data ? <Loading /> : !docs.length ? (
        <Card className="items-center gap-3 px-6 py-14 text-center">
          <FolderOpenIcon className="size-10 text-muted-foreground" />
          <p className="max-w-md text-sm text-muted-foreground">Keep cover letters, monthly reports, budgets and agreements here, filed by month and year. They are stored privately and only people signed in to the dashboard can open them.</p>
          <Button onClick={() => setUploading(true)}><UploadIcon /> Upload documents</Button>
        </Card>
      ) : (
        <>
          <Tabs value={cat} onValueChange={setCat} className="max-w-full overflow-x-auto">
            <TabsList variant="line">
              <TabsTrigger value="" className="px-3">All <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{base.length}</span></TabsTrigger>
              {DOC_CATEGORY.filter((c) => base.some((d) => d.category === c.value)).map((c) => (
                <TabsTrigger key={c.value} value={c.value} className="px-3">{c.label} <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{base.filter((d) => d.category === c.value).length}</span></TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox value={q} onChange={setQ} placeholder="Search documents…" className="bg-card sm:w-64" />
            <div className="w-[calc(50%-4px)] sm:w-36"><SelectField value={year} onChange={setYear} options={[{ value: "", label: "All years" }, ...years.map((y) => ({ value: String(y), label: String(y) }))]} /></div>
            <div className="w-[calc(50%-4px)] sm:w-56"><SelectField value={funder} onChange={setFunder} options={funderOptions} /></div>
          </div>
          {groups.length ? groups.map(([period, list]) => (
            <section key={period} className="grid gap-2">
              <h2 className="text-sm font-semibold text-muted-foreground">{period}</h2>
              <Card className="gap-0 divide-y py-0">
                {list.map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap">
                    <FileBadge name={d.file_name || d.title} />
                    <button type="button" onClick={() => open(d, false)} className="min-w-0 flex-1 text-left">
                      <span className="block truncate font-medium hover:underline">{d.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">{[donorName(d.donor_id) && "For " + donorName(d.donor_id), d.file_name, size(d.file_size)].filter(Boolean).join(" · ")}</span>
                    </button>
                    <Badge variant="outline" className="shrink-0">{label(DOC_CATEGORY, d.category)}</Badge>
                    <div className="flex shrink-0 gap-1">
                      <Button size="icon" variant="ghost" aria-label={`Open ${d.title}`} onClick={() => open(d, false)}><EyeIcon /></Button>
                      <Button size="icon" variant="ghost" aria-label={`Download ${d.title}`} onClick={() => open(d, true)}><DownloadIcon /></Button>
                      <Button size="icon" variant="ghost" aria-label={`Edit ${d.title}`} onClick={() => setEdit(d)}><PencilIcon /></Button>
                    </div>
                  </div>
                ))}
              </Card>
            </section>
          )) : <Card className="py-12 text-center text-sm text-muted-foreground">No documents match these filters.</Card>}
        </>
      )}
      <UploadDialog open={uploading} onOpenChange={setUploading} donors={data?.donors || []} onSaved={reload} />
      <EditDialog doc={edit} onClose={() => setEdit(null)} donors={data?.donors || []} onSaved={reload} />
    </Page>
  )
}

// Category, month, year and funder, shared by the upload and edit forms
function DocFields({ v, set, donors }: { v: Row; set: (p: Row) => void; donors: Row[] }) {
  const thisYear = new Date().getFullYear()
  const donorChoices = donors.map((d) => ({ value: d.id, label: lookupLabel("donors", d) })).sort((a, b) => a.label.localeCompare(b.label))
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="grid gap-1.5"><Label htmlFor="doc_cat">Category</Label><SelectField id="doc_cat" value={v.category} options={DOC_CATEGORY} onChange={(c) => set({ category: c, ...(c === "annual_report" ? { doc_month: "" } : {}) })} /></div>
      <div className="grid min-w-0 gap-1.5"><Label htmlFor="doc_funder">For a funder (optional)</Label>
        <SearchSelect id="doc_funder" value={v.donor_id ?? ""} onChange={(id) => set({ donor_id: id })} placeholder="Not for a funder" choices={donorChoices} extra={[{ value: "", label: "Not for a funder" }]} /></div>
      <div className="grid gap-1.5"><Label htmlFor="doc_month">Month</Label>
        <SelectField id="doc_month" value={String(v.doc_month ?? "")} onChange={(m) => set({ doc_month: m })} options={[{ value: "", label: "Whole year" }, ...MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))]} /></div>
      <div className="grid gap-1.5"><Label htmlFor="doc_year">Year</Label>
        <SelectField id="doc_year" value={String(v.doc_year)} onChange={(y) => set({ doc_year: y })} options={Array.from({ length: thisYear - 2009 }, (_, i) => String(thisYear + 1 - i)).map((y) => ({ value: y, label: y }))} /></div>
      <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="doc_notes">Notes (optional)</Label><Textarea id="doc_notes" rows={2} value={v.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} /></div>
    </div>
  )
}

function UploadDialog({ open, onOpenChange, donors, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; donors: Row[]; onSaved: () => void }) {
  const db = useDb()
  const now = new Date()
  const [files, setFiles] = useState<{ file: File; title: string }[]>([])
  const [v, setV] = useState<Row>({})
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [done, setDone] = useState(0), [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!open) return
    setFiles([]); setErr(""); setDone(0)
    setV({ category: "monthly_report", doc_month: String(now.getMonth() + 1), doc_year: String(now.getFullYear()), donor_id: "", notes: "" })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  function add(list: FileList | null) {
    if (!list) return
    const picked = [...list]
    const bad = picked.find((f) => !allowed(f.name))
    const big = picked.find((f) => f.size > MAX_MB * 1024 * 1024)
    if (bad) toast.error(`${bad.name}: please use a PDF, Word, Excel, PowerPoint or photo file.`)
    if (big) toast.error(`${big.name} is over ${MAX_MB} MB.`)
    setFiles((f) => [...f, ...picked.filter((x) => allowed(x.name) && x.size <= MAX_MB * 1024 * 1024).map((file) => ({ file, title: titleFrom(file.name) }))])
    if (input.current) input.current.value = ""
  }

  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr("")
    if (!files.length) return setErr("Choose at least one file.")
    if (files.some((f) => !f.title.trim())) return setErr("Give every file a title.")
    setBusy(true)
    let saved = 0
    try {
      for (const f of files) {
        const path = await db.uploadDocument(f.file, "library")
        await db.insert("documents", { title: f.title.trim(), category: v.category, doc_year: Number(v.doc_year), doc_month: v.doc_month ? Number(v.doc_month) : null,
          donor_id: v.donor_id || null, notes: v.notes.trim(), file_path: path, file_name: f.file.name, file_size: f.file.size })
        saved++; setDone(saved)
      }
      toast.success(saved === 1 ? "Document saved" : `${saved} documents saved`)
      onOpenChange(false); onSaved()
    } catch (ex) {
      setErr(`Saved ${saved} of ${files.length}. ${files[saved]?.file.name} failed: ${friendly((ex as Error).message)}`)
      setFiles((f) => f.slice(saved)); if (saved) onSaved()
    }
    setBusy(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader><DialogTitle>Upload documents</DialogTitle><DialogDescription>Choose one or more files. They are filed together under the category and month below.</DialogDescription></DialogHeader>
          <button type="button" onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); add(e.dataTransfer.files) }}
            className={"flex flex-col items-center gap-1.5 rounded-lg border-2 border-dashed px-4 py-6 text-sm transition-colors " + (dragging ? "border-primary bg-primary/5" : "hover:bg-muted/60")}>
            <UploadIcon className="size-6 text-muted-foreground" />
            <span className="font-medium">Choose files, or drop them here</span>
            <span className="text-xs text-muted-foreground">PDF, Word, Excel, PowerPoint or photos, up to {MAX_MB} MB each</span>
          </button>
          <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => add(e.target.files)} />
          {files.length > 0 && (
            <div className="grid gap-2">
              {files.map((f, i) => (
                <div key={i} className="flex items-center gap-2">
                  <FileBadge name={f.file.name} />
                  <div className="grid min-w-0 flex-1 gap-0.5">
                    <Input aria-label={`Title for ${f.file.name}`} value={f.title} onChange={(e) => setFiles((x) => x.map((y, j) => j === i ? { ...y, title: e.target.value } : y))} />
                    <span className="truncate text-xs text-muted-foreground">{f.file.name} · {size(f.file.size)}</span>
                  </div>
                  <Button type="button" size="icon" variant="ghost" aria-label={`Remove ${f.file.name}`} disabled={busy} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}><XIcon /></Button>
                </div>
              ))}
            </div>
          )}
          <DocFields v={v} set={(p) => setV((x) => ({ ...x, ...p }))} donors={donors} />
          {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || !files.length}>{busy ? `Uploading ${done + 1} of ${files.length}…` : `Save ${files.length || ""} document${files.length === 1 ? "" : "s"}`}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function EditDialog({ doc, onClose, donors, onSaved }: { doc: Row | null; onClose: () => void; donors: Row[]; onSaved: () => void }) {
  const db = useDb()
  const [v, setV] = useState<Row>({})
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [confirm, setConfirm] = useState(false)
  const [replace, setReplace] = useState<File | null>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (doc) { setV({ ...doc, doc_month: doc.doc_month ? String(doc.doc_month) : "", doc_year: String(doc.doc_year), donor_id: doc.donor_id || "" }); setErr(""); setReplace(null) } }, [doc])

  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr("")
    if (!v.title?.trim()) return setErr("Give the document a title.")
    setBusy(true)
    try {
      const row: Row = { title: v.title.trim(), category: v.category, doc_year: Number(v.doc_year), doc_month: v.doc_month ? Number(v.doc_month) : null, donor_id: v.donor_id || null, notes: (v.notes || "").trim() }
      if (replace) Object.assign(row, { file_path: await db.uploadDocument(replace, "library"), file_name: replace.name, file_size: replace.size })
      await db.update("documents", doc!.id, row)
      if (replace && doc!.file_path) await db.removeDocument(doc!.file_path).catch(() => {})
      toast.success("Document saved"); onClose(); onSaved()
    } catch (ex) { setErr("Could not save: " + friendly((ex as Error).message)) }
    setBusy(false)
  }

  return (
    <>
      <Dialog open={!!doc} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <form onSubmit={save} className="grid gap-4">
            <DialogHeader><DialogTitle>Edit document</DialogTitle><DialogDescription className="truncate">{doc?.file_name}</DialogDescription></DialogHeader>
            <div className="grid gap-1.5"><Label htmlFor="doc_title">Title</Label><Input id="doc_title" value={v.title ?? ""} onChange={(e) => setV((x) => ({ ...x, title: e.target.value }))} /></div>
            <DocFields v={v} set={(p) => setV((x) => ({ ...x, ...p }))} donors={donors} />
            <div className="flex items-center gap-2 text-sm">
              <Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()}><UploadIcon /> Replace file</Button>
              <span className="truncate text-muted-foreground">{replace ? replace.name : "Keep the current file"}</span>
              <input ref={input} type="file" accept={ACCEPT} hidden onChange={(e) => { const f = e.target.files?.[0]; if (f && allowed(f.name) && f.size <= MAX_MB * 1024 * 1024) setReplace(f); else if (f) toast.error("Please use a PDF, Word, Excel, PowerPoint or photo file up to 20 MB.") }} />
            </div>
            {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
            <DialogFooter className="gap-2 sm:justify-between">
              <Button type="button" variant="ghost" className="text-destructive" onClick={() => setConfirm(true)}><Trash2Icon /> Delete</Button>
              <div className="flex gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button></div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete “{doc?.title}”?</AlertDialogTitle><AlertDialogDescription>The file is deleted from storage too. This cannot be undone.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" onClick={async () => {
              try { await db.remove("documents", doc!.id); await db.removeDocument(doc!.file_path).catch(() => {}); toast.success("Document deleted"); setConfirm(false); onClose(); onSaved() }
              catch (ex) { toast.error("Could not delete: " + (ex as Error).message) }
            }}>Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
