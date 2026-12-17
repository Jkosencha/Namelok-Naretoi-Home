import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { BookOpenIcon, PlusIcon, StarIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { SearchBox } from "@/components/bits"
import { ErrorNote, Loading, Page } from "@/components/page"
import { STORY_CATEGORIES, StoryDialog } from "@/components/story-dialog"
import { useTables } from "@/lib/backend"
import { label } from "@/lib/domain"
import { siteImg, type Row } from "@/lib/format"

// Every story in one list. A story about a child is the same record shown on that child's page.
export function StoriesPage() {
  const { data, error, reload } = useTables(["stories", "children"], { stories: { order: "sort_order", ascending: true }, children: { order: "first_name", ascending: true } })
  const [q, setQ] = useState("")
  const [tab, setTab] = useState("all")
  const [edit, setEdit] = useState<{ open: boolean; row: Row | null }>({ open: false, row: null })

  const kids = useMemo(() => data?.children || [], [data])
  const kidById = useMemo(() => new Map(kids.map((k) => [k.id, k])), [kids])
  const rows = useMemo(() => data?.stories || [], [data])
  const counts = { all: rows.length, website: rows.filter((r) => r.published).length, drafts: rows.filter((r) => !r.published).length }
  const shown = useMemo(() => rows.filter((r) => {
    if (tab === "website" && !r.published) return false
    if (tab === "drafts" && r.published) return false
    if (!q) return true
    const k = kidById.get(r.child_id)
    return [r.title, r.child_name, r.summary, k?.first_name, k?.last_name].join(" ").toLowerCase().includes(q.toLowerCase())
  }), [rows, tab, q, kidById])

  return (
    <Page title="Stories" actions={<Button onClick={() => setEdit({ open: true, row: null })}><PlusIcon /> Add story</Button>}>
      {error ? <ErrorNote message={error} /> : !data ? <Loading /> : (
        <Card className="gap-0 py-0">
          <div className="flex flex-wrap items-center gap-3 border-b p-3">
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList>
                <TabsTrigger value="all">All ({counts.all})</TabsTrigger>
                <TabsTrigger value="website">On the website ({counts.website})</TabsTrigger>
                <TabsTrigger value="drafts">Drafts ({counts.drafts})</TabsTrigger>
              </TabsList>
            </Tabs>
            <SearchBox value={q} onChange={setQ} placeholder="Search stories or children…" className="sm:ml-auto sm:w-72" />
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-20 px-4">Photo</TableHead><TableHead className="px-4">Title</TableHead><TableHead className="px-4">Child</TableHead>
                <TableHead className="px-4">Category</TableHead><TableHead className="px-4">Website</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.length ? shown.map((r) => {
                const k = kidById.get(r.child_id)
                const open = () => setEdit({ open: true, row: r })
                return (
                  <TableRow key={r.id} tabIndex={0} className="cursor-pointer" onClick={open} onKeyDown={(e) => { if (e.key === "Enter") open() }}>
                    <TableCell className="px-4">{r.image_url ? <img src={siteImg(r.image_url)} alt="" className="h-10 w-14 rounded-md object-cover" />
                      : <span className="flex h-10 w-14 items-center justify-center rounded-md bg-muted"><BookOpenIcon className="size-4 text-muted-foreground" /></span>}</TableCell>
                    <TableCell className="px-4"><span className="font-medium">{r.title}</span>{r.featured && <StarIcon className="ml-1.5 inline size-3.5 fill-amber-400 text-amber-500" aria-label="Featured" />}
                      {r.summary && <p className="line-clamp-1 max-w-md text-xs text-muted-foreground">{r.summary}</p>}</TableCell>
                    <TableCell className="px-4">{k
                      ? <Link to={`/children/${k.id}`} onClick={(e) => e.stopPropagation()} className="underline-offset-2 hover:underline">{`${k.first_name} ${k.last_name}`.trim()}</Link>
                      : <span className="text-muted-foreground">{r.child_name || "Not about one child"}</span>}</TableCell>
                    <TableCell className="px-4">{label(STORY_CATEGORIES, r.category)}</TableCell>
                    <TableCell className="px-4">{r.published
                      ? <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">Published</Badge>
                      : <Badge variant="outline">Draft</Badge>}</TableCell>
                  </TableRow>
                )
              }) : (
                <TableRow><TableCell colSpan={5} className="h-28 text-center text-muted-foreground">
                  {rows.length ? "Nothing matches." : "No stories yet. Use “Add story”, or write one from a child's page."}
                </TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      )}
      <StoryDialog open={edit.open} row={edit.row} kids={kids} onOpenChange={(o) => setEdit((x) => ({ ...x, open: o }))} onSaved={reload} />
    </Page>
  )
}
