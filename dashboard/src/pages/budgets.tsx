import { useEffect, useMemo, useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { toast } from "sonner"
import { ArrowLeftIcon, CopyIcon, DownloadIcon, PencilIcon, PiggyBankIcon, PlusIcon, PrinterIcon, ReceiptIcon, Trash2Icon, TriangleAlertIcon, WalletIcon, XIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { MoreItem, MoreMenu, MoreSeparator, Stat } from "@/components/bits"
import { ExpenseDialog } from "@/components/expense-dialog"
import { ErrorNote, Loading, Page } from "@/components/page"
import { SearchSelect } from "@/components/pickers"
import { SelectField } from "@/components/record-dialog"
import { useDb, useTables } from "@/lib/backend"
import { budgetSummary, nextPeriod, periodName, thisQuarter } from "@/lib/budgets"
import { CURRENCIES, EXPENSE_CATEGORY, label, lookupLabel } from "@/lib/domain"
import { cash, fmtDate, friendly, iso, longDate, money, rate, type Row } from "@/lib/format"
import { downloadCsv } from "@/lib/funds"

const pct = (n: number) => `${Math.round(n * 100)}%`
const funderName = (b: Row, donors: Row[]) => (b.donor_id ? donors.find((d) => d.id === b.donor_id)?.name || "Funder removed" : "General funds")

// A thin bar: how much of the money is used, with a marker for how much of the time has passed
function UsedBar({ used, time }: { used: number; time?: number }) {
  const over = used > 1
  return (
    <div className="relative h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${pct(used)} used`}>
      <div className="h-full rounded-full transition-all" style={{ width: `${Math.min(100, used * 100)}%`, background: over ? "var(--destructive)" : used > 0.9 ? "var(--chart-3)" : "var(--chart-1)" }} />
      {time != null && time > 0 && time < 1 && <span className="absolute inset-y-0 w-0.5 bg-foreground/40" style={{ left: `${time * 100}%` }} title={`${pct(time)} of the period has passed`} />}
    </div>
  )
}

export function BudgetsPage() {
  const { data, error, reload } = useTables(["budgets", "budget_lines", "expenses", "donors", "donations"], { budgets: { order: "period_start" } })
  const [funder, setFunder] = useState("all")
  const [adding, setAdding] = useState(false)
  const navigate = useNavigate()
  const list = useMemo(() => (data?.budgets || []).filter((b) => funder === "all" || (funder === "" ? !b.donor_id : b.donor_id === funder))
    .map((b) => ({ b, s: budgetSummary(b, data!.budget_lines, data!.expenses, data!.donations, data!.donors) })), [data, funder])
  const groups: [string, typeof list][] = [["Current and upcoming", list.filter((x) => x.s.status !== "ended")], ["Ended", list.filter((x) => x.s.status === "ended")]]
  const funders = useMemo(() => [...new Set((data?.budgets || []).map((b) => b.donor_id || ""))], [data])

  return (
    <Page title="Budgets" actions={<Button onClick={() => setAdding(true)}><PlusIcon /> New budget</Button>}>
      {error ? <ErrorNote message={error} /> : !data ? <Loading /> : !data.budgets.length ? (
        <Card className="items-center gap-3 px-6 py-14 text-center">
          <PiggyBankIcon className="size-10 text-muted-foreground" />
          <p className="max-w-md text-sm text-muted-foreground">Add what each funder allocated for a period, for example Third Ladder for Q1, split into lines such as food, medical and school fees.
            Expenses you record as paid from that funder then count against the lines on their own, and you can see what is left at any time.</p>
          <Button onClick={() => setAdding(true)}><PlusIcon /> New budget</Button>
        </Card>
      ) : (
        <>
          {funders.length > 1 && (
            <div className="w-full sm:w-64"><SelectField value={funder} onChange={setFunder}
              options={[{ value: "all", label: "All funders" }, ...funders.map((id) => ({ value: id, label: id ? data.donors.find((d) => d.id === id)?.name || "Funder removed" : "General funds" })).sort((a, b) => a.label.localeCompare(b.label))]} /></div>
          )}
          {groups.map(([title, items]) => items.length > 0 && (
            <section key={title} className="grid gap-3">
              <h2 className="text-sm font-semibold text-muted-foreground">{title}</h2>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {items.sort((x, y) => (x.b.period_start < y.b.period_start ? 1 : -1)).map(({ b, s }) => (
                  <Link key={b.id} to={"/budgets/" + b.id} className="group rounded-xl focus-visible:outline-2 focus-visible:outline-ring">
                    <Card className="h-full gap-3 px-5 py-5 transition-shadow group-hover:shadow-md">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0"><p className="truncate font-semibold">{b.title}</p><p className="text-xs text-muted-foreground">{funderName(b, data.donors)} · {fmtDate(b.period_start)} to {fmtDate(b.period_end)}</p></div>
                        {s.status === "upcoming" ? <Badge variant="outline">Upcoming</Badge> : s.remaining < 0 ? <Badge variant="destructive">Over</Badge> : null}
                      </div>
                      <UsedBar used={s.used} time={s.status === "current" ? s.timeUsed : undefined} />
                      <div className="grid grid-cols-3 gap-2 text-sm">
                        <div><p className="text-xs text-muted-foreground">Allocated</p><p className="font-medium tabular-nums">{money(s.allocated)}</p></div>
                        <div><p className="text-xs text-muted-foreground">Spent</p><p className="font-medium tabular-nums">{money(s.spent)}</p></div>
                        <div><p className="text-xs text-muted-foreground">Remaining</p><p className={"font-semibold tabular-nums " + (s.remaining < 0 ? "text-destructive" : "")}>{money(s.remaining)}</p></div>
                      </div>
                    </Card>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </>
      )}
      <BudgetDialog open={adding} onOpenChange={setAdding} onSaved={(id) => { reload(); if (id) navigate("/budgets/" + id) }} />
    </Page>
  )
}

export function BudgetPage() {
  const { id } = useParams()
  const db = useDb()
  const navigate = useNavigate()
  const { data, error, reload } = useTables(["budgets", "budget_lines", "expenses", "donors", "donations"], { budgets: { eq: { id } }, budget_lines: { eq: { budget_id: id } } })
  const b = data?.budgets[0]
  const [editing, setEditing] = useState(false), [copying, setCopying] = useState(false), [confirm, setConfirm] = useState(false)
  const [expense, setExpense] = useState<{ open: boolean; row: Row | null }>({ open: false, row: null })
  useEffect(() => { if (data && !b) navigate("/budgets") }, [data, b, navigate])
  const s = useMemo(() => (b ? budgetSummary(b, data!.budget_lines, data!.expenses, data!.donations, data!.donors) : null), [b, data])
  const funder = b ? funderName(b, data!.donors) : ""
  const lineOf = (e: Row) => s?.rows.find((r) => r.expenses.includes(e))?.name || ""

  function csv() {
    if (!b || !s) return
    downloadCsv(`${b.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`, [b.title, "", "", "", ""], [
      ["Funder", funder, "", "", ""], ["Period", `${b.period_start} to ${b.period_end}`, "", "", ""],
      ...(b.currency !== "KES" && b.original_amount ? [["Allocated in " + b.currency, Number(b.original_amount), "Rate", Number(b.exchange_rate) || "", ""]] : []),
      [], ["Budget line", "Allocated (KES)", "Spent (KES)", "Remaining (KES)", "Used"],
      ...s.rows.map((r) => [r.name, r.allocated, r.spent, r.remaining, r.allocated ? pct(r.spent / r.allocated) : ""]),
      ["Total", s.allocated, s.spent, s.remaining, pct(s.used)],
      [], ["Date", "What for", "Budget line", "Paid to", "Amount (KES)", "Receipt"],
      ...s.expenses.map((e) => [e.spent_on, e.description, lineOf(e), e.vendor, Number(e.amount), e.receipt_path ? "Yes" : "Missing"]),
    ])
  }

  const actions = b && s && (
    <>
      <Button variant="outline" asChild><Link to="/budgets"><ArrowLeftIcon /> All budgets</Link></Button>
      <Button variant="outline" onClick={() => setExpense({ open: true, row: null })}><ReceiptIcon /> Record expense</Button>
      <Button variant="outline" onClick={csv}><DownloadIcon /> Excel</Button>
      <Button onClick={() => window.print()}><PrinterIcon /> Print / Save PDF</Button>
      <MoreMenu>
        <MoreItem onSelect={() => setEditing(true)}><PencilIcon /> Edit budget</MoreItem>
        <MoreItem onSelect={() => setCopying(true)}><CopyIcon /> Next period from this one</MoreItem>
        <MoreSeparator />
        <MoreItem variant="destructive" onSelect={() => setConfirm(true)}><Trash2Icon /> Delete budget</MoreItem>
      </MoreMenu>
    </>
  )
  const next = b ? nextPeriod(b) : null

  return (
    <Page title={b?.title || "Budget"} actions={actions}>
      {error ? <ErrorNote message={error} /> : !b || !s ? <Loading /> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat icon={WalletIcon} tone={1} title="Allocated" value={money(s.allocated)} sub={b.currency !== "KES" && b.original_amount ? `${cash(b.original_amount, b.currency)} at ${rate(b.exchange_rate)}` : funder} />
            <Stat icon={ReceiptIcon} tone={4} title="Spent" value={money(s.spent)} sub={`${pct(s.used)} of the budget · ${s.expenses.length} expense${s.expenses.length === 1 ? "" : "s"}`} />
            <Stat icon={PiggyBankIcon} tone={2} title="Remaining" value={money(s.remaining)} sub={s.status === "current" ? `${pct(s.timeUsed)} of the period has passed` : s.status === "upcoming" ? "Not started yet" : "Period has ended"} />
            <Stat icon={PlusIcon} tone={3} title={`Received from ${b.donor_id ? funder : "donors"}`} value={b.donor_id ? money(s.received) : "-"} sub="in this period, from Donations" />
          </div>
          {s.remaining < 0 && <p className="flex w-fit items-center gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive"><TriangleAlertIcon className="size-4" /> Spending is {money(-s.remaining)} over this budget.</p>}
          {s.linesTotal > 0 && Math.round(s.linesTotal) !== Math.round(s.allocated) && (
            <p className="w-fit rounded-lg bg-chart-3/15 px-3 py-2 text-sm">The lines add up to {money(s.linesTotal)}, but the budget is {money(s.allocated)}. <button className="font-medium underline underline-offset-2" onClick={() => setEditing(true)}>Edit the budget</button> to match them.</p>
          )}
          <BudgetStatement b={b} s={s} funder={funder} onExpense={(e) => setExpense({ open: true, row: e })} />
        </>
      )}
      {b && <BudgetDialog open={editing} onOpenChange={setEditing} budget={b} lines={data!.budget_lines} onSaved={() => reload()} />}
      {b && next && <BudgetDialog open={copying} onOpenChange={setCopying} lines={data!.budget_lines} onSaved={(nid) => { if (nid) navigate("/budgets/" + nid) }}
        copyOf={{ ...b, period_start: next.start, period_end: next.end }} />}
      <ExpenseDialog open={expense.open} row={expense.row} donorId={b?.donor_id || undefined} onOpenChange={(o) => setExpense((x) => ({ ...x, open: o }))} onSaved={reload} />
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete this budget?</AlertDialogTitle>
            <AlertDialogDescription>The budget and its lines are deleted. The expenses stay, they just no longer count against it.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" onClick={async () => {
              try { await db.remove("budgets", b!.id); toast.success("Budget deleted"); navigate("/budgets") } catch (e) { toast.error("Could not delete: " + (e as Error).message) }
            }}>Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Page>
  )
}

// The budget as a document to send: allocated, spent and remaining per line, then every expense
function BudgetStatement({ b, s, funder, onExpense }: { b: Row; s: ReturnType<typeof budgetSummary>; funder: string; onExpense: (e: Row) => void }) {
  const lineOf = (e: Row) => s.rows.find((r) => r.expenses.includes(e))?.name || ""
  return (
    <article className="report-doc light mx-auto w-full max-w-[920px] rounded-md border bg-white p-6 text-[13.5px] leading-relaxed text-neutral-700 shadow-lg sm:p-10 [&_h1]:text-neutral-900 [&_h2]:text-neutral-900" style={{ colorScheme: "light" }}>
      <header className="flex items-center gap-5 border-b-[3px] pb-5" style={{ borderColor: "var(--chart-1)" }}>
        <img src="../images/logo.png" alt="" className="size-16" />
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--chart-1)" }}>Namelok Naretoi Home · Narok, Kenya</p>
          <h1 className="mt-1 text-2xl font-bold leading-tight">Budget and expenditure: {b.title}</h1>
          <p className="text-neutral-500">{longDate(b.period_start)} to {longDate(b.period_end)} · {b.donor_id ? `Funds from ${funder}` : "General funds"}</p>
        </div>
      </header>

      <div className="mt-6 grid grid-cols-3 gap-3">
        {([["Allocated", s.allocated, "var(--chart-1)"], ["Spent", s.spent, "var(--chart-4)"], ["Remaining", s.remaining, "var(--chart-2)"]] as const).map(([t, v, c]) => (
          <div key={t} className="rounded-lg border-t-[3px] bg-neutral-50 px-4 py-3" style={{ borderColor: c }}>
            <p className={"whitespace-nowrap text-lg font-bold leading-tight " + (t === "Remaining" && v < 0 ? "text-red-600" : "text-neutral-900")}>{money(v)}</p><p className="text-xs text-neutral-500">{t}</p>
          </div>
        ))}
      </div>
      {b.currency !== "KES" && b.original_amount && <p className="mt-2 text-xs text-neutral-500">Allocated {cash(b.original_amount, b.currency)}, converted at {rate(b.exchange_rate)} KES per {b.currency}.</p>}

      <h2 className="mb-2 mt-7 border-b pb-1.5 text-lg font-semibold">Budget lines</h2>
      {s.rows.length ? (
        <Table>
          <TableHeader><TableRow><TableHead className="px-1">Line</TableHead><TableHead className="px-1 text-right">Allocated</TableHead><TableHead className="px-1 text-right">Spent</TableHead><TableHead className="px-1 text-right">Remaining</TableHead><TableHead className="w-32 px-1 print:hidden"><span className="sr-only">Used</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {s.rows.map((r) => (
              <TableRow key={r.id || "outside"} className={r.id ? "" : "italic"}>
                <TableCell className="whitespace-normal px-1"><span className="font-medium text-neutral-900">{r.name}</span>{r.category && r.name !== label(EXPENSE_CATEGORY, r.category) && <span className="block text-xs text-neutral-500">{label(EXPENSE_CATEGORY, r.category)}</span>}</TableCell>
                <TableCell className="px-1 text-right tabular-nums">{r.id ? money(r.allocated) : "-"}</TableCell>
                <TableCell className="px-1 text-right tabular-nums">{money(r.spent)}</TableCell>
                <TableCell className={"px-1 text-right font-medium tabular-nums " + (r.remaining < 0 ? "text-red-600" : "")}>{money(r.remaining)}</TableCell>
                <TableCell className="px-1 print:hidden">{r.id && <UsedBar used={r.allocated ? r.spent / r.allocated : r.spent ? 2 : 0} />}</TableCell>
              </TableRow>
            ))}
            <TableRow className="font-semibold text-neutral-900"><TableCell className="px-1">Total</TableCell><TableCell className="px-1 text-right tabular-nums">{money(s.allocated)}</TableCell>
              <TableCell className="px-1 text-right tabular-nums">{money(s.spent)}</TableCell><TableCell className={"px-1 text-right tabular-nums " + (s.remaining < 0 ? "text-red-600" : "")}>{money(s.remaining)}</TableCell><TableCell className="print:hidden" /></TableRow>
          </TableBody>
        </Table>
      ) : <p className="text-sm italic text-neutral-500">No lines yet: the whole budget is one amount.</p>}

      <h2 className="mb-2 mt-7 border-b pb-1.5 text-lg font-semibold">Expenses</h2>
      {s.expenses.length ? (
        <Table>
          <TableHeader><TableRow><TableHead className="px-1">Date</TableHead><TableHead className="px-1">What for</TableHead><TableHead className="px-1">Line</TableHead><TableHead className="px-1 text-right">Amount</TableHead></TableRow></TableHeader>
          <TableBody>
            {s.expenses.map((e) => (
              <TableRow key={e.id} className="cursor-pointer print:cursor-auto" onClick={() => onExpense(e)}>
                <TableCell className="px-1 tabular-nums">{fmtDate(e.spent_on)}</TableCell>
                <TableCell className="whitespace-normal px-1"><span className="text-neutral-900">{e.description}</span>{e.vendor && <span className="block text-xs text-neutral-500">{e.vendor}{e.receipt_path ? "" : " · receipt missing"}</span>}</TableCell>
                <TableCell className="whitespace-normal px-1">{lineOf(e)}</TableCell>
                <TableCell className="px-1 text-right tabular-nums">{money(e.amount)}</TableCell>
              </TableRow>
            ))}
            <TableRow className="font-semibold text-neutral-900"><TableCell colSpan={3} className="px-1">Total spent</TableCell><TableCell className="px-1 text-right tabular-nums">{money(s.spent)}</TableCell></TableRow>
          </TableBody>
        </Table>
      ) : <p className="text-sm italic text-neutral-500">No expenses paid from {b.donor_id ? funder : "general funds"} in this period yet. Record them under Expenses with “Paid from: {b.donor_id ? funder : "General funds"}”.</p>}
      {b.notes && <><h2 className="mb-2 mt-7 border-b pb-1.5 text-lg font-semibold">Notes</h2><p className="whitespace-pre-wrap">{b.notes}</p></>}
      <footer className="mt-8 border-t pt-3 text-xs text-neutral-500">
        <p>Namelok Naretoi Home · Narok, Kenya · 0722 537 380</p>
        <p>From the Namelok dashboard, {fmtDate(iso(new Date()))}. Receipts are kept on file and available on request.</p>
      </footer>
    </article>
  )
}

type LineDraft = { id?: string; category: string; name: string; amount: string }

// New budget, edit a budget, or start the next period from one
function BudgetDialog({ open, onOpenChange, budget, copyOf, lines = [], onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; budget?: Row; copyOf?: Row; lines?: Row[]; onSaved: (id?: string) => void
}) {
  const db = useDb()
  const [donors, setDonors] = useState<Row[]>([])
  const [others, setOthers] = useState<Row[]>([])
  const [v, setV] = useState<Row>({})
  const [draft, setDraft] = useState<LineDraft[]>([])
  const [titleEdited, setTitleEdited] = useState(false)
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false)
  const source = budget || copyOf

  useEffect(() => {
    if (!open) return
    setErr("")
    Promise.all([db.list("donors"), db.list("budgets")]).then(([d, b]) => { setDonors(d); setOthers(b) })
    const q = thisQuarter()
    const start = source ? { donor_id: source.donor_id || "", period_start: source.period_start, period_end: source.period_end, amount: String(source.amount ?? ""), currency: source.currency || "KES",
      original_amount: source.original_amount ?? "", exchange_rate: source.exchange_rate ?? "", notes: budget ? source.notes : "", title: budget ? source.title : "" }
      : { donor_id: "", period_start: q.start, period_end: q.end, amount: "", currency: "KES", original_amount: "", exchange_rate: "", notes: "", title: "" }
    setV(start)
    setTitleEdited(!!budget)
    setDraft(source ? lines.filter((l) => l.budget_id === source.id).sort((a, b) => a.sort_order - b.sort_order)
      .map((l) => ({ id: budget ? l.id : undefined, category: l.category, name: l.name, amount: String(l.amount) })) : [{ category: "food", name: "Food", amount: "" }])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const set = (patch: Row) => setV((x) => ({ ...x, ...patch }))
  const funder = v.donor_id ? donors.find((d) => d.id === v.donor_id) : null
  const autoTitle = `${funder ? funder.name : "General funds"} ${v.period_start && v.period_end ? periodName(v.period_start, v.period_end) : ""}`.trim()
  const title = titleEdited ? v.title : autoTitle
  const linesTotal = draft.reduce((t, l) => t + (Number(l.amount) || 0), 0)
  const used = new Set(draft.map((l) => l.category))
  const overlap = others.find((o) => o.id !== budget?.id && (o.donor_id || "") === v.donor_id && o.period_start <= v.period_end && o.period_end >= v.period_start)
  const setPeriod = (start: Date, end: Date) => set({ period_start: iso(start), period_end: iso(end) })
  const n = new Date(), qm = Math.floor(n.getMonth() / 3) * 3

  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr("")
    if (!title.trim()) return setErr("Give the budget a name.")
    if (!v.period_start || !v.period_end || v.period_end < v.period_start) return setErr("Choose when the budget starts and ends (the end can't be before the start).")
    const clean = draft.filter((l) => l.name.trim() || Number(l.amount))
    if (clean.some((l) => !l.name.trim())) return setErr("Give every budget line a name.")
    const amount = v.amount === "" ? linesTotal : Number(v.amount)
    if (!(amount >= 0)) return setErr("Enter the total allocated, in KES.")
    setBusy(true)
    try {
      const row = { donor_id: v.donor_id || null, title: title.trim(), period_start: v.period_start, period_end: v.period_end, amount, currency: v.currency,
        original_amount: v.currency !== "KES" && v.original_amount !== "" ? Number(v.original_amount) : null, exchange_rate: v.currency !== "KES" && v.exchange_rate !== "" ? Number(v.exchange_rate) : null, notes: v.notes.trim() }
      const saved = budget ? await db.update("budgets", budget.id, row) : await db.insert("budgets", row)
      // Lines: remove the ones taken out, then save the rest in order
      if (budget) for (const old of lines.filter((l) => l.budget_id === budget.id && !clean.some((c) => c.id === l.id))) await db.remove("budget_lines", old.id)
      for (const [i, l] of clean.entries()) {
        const data = { budget_id: saved.id, name: l.name.trim(), category: l.category, amount: Number(l.amount) || 0, sort_order: i }
        if (l.id) await db.update("budget_lines", l.id, data); else await db.insert("budget_lines", data)
      }
      toast.success(budget ? "Budget saved" : "Budget added")
      onOpenChange(false); onSaved(saved.id)
    } catch (ex) { setErr("Could not save: " + friendly((ex as Error).message)) }
    setBusy(false)
  }

  const donorChoices = donors.map((d) => ({ value: d.id, label: lookupLabel("donors", d) })).sort((a, b) => a.label.localeCompare(b.label))
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{budget ? "Edit budget" : copyOf ? "Next period" : "New budget"}</DialogTitle>
            <DialogDescription>{copyOf ? "The lines are copied from the last period. Check the amounts and save." : "What a funder allocated for a period, and how it is split."}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid min-w-0 gap-1.5"><Label htmlFor="bu_funder">Funder</Label>
              <SearchSelect id="bu_funder" value={v.donor_id ?? ""} onChange={(id) => set({ donor_id: id })} placeholder="General funds" choices={donorChoices} extra={[{ value: "", label: "General funds" }]} />
              <p className="text-xs text-muted-foreground">Expenses “paid from” this funder in the period count against this budget.</p></div>
            <div className="grid gap-1.5"><Label htmlFor="bu_title">Name</Label>
              <Input id="bu_title" value={title} onChange={(e) => { setTitleEdited(true); set({ title: e.target.value }) }} />
              {titleEdited && !budget && <button type="button" className="w-fit text-xs text-muted-foreground underline underline-offset-2" onClick={() => setTitleEdited(false)}>Name it automatically</button>}</div>
            <div className="grid gap-1.5 sm:col-span-2"><Label>Period</Label>
              <div className="flex flex-wrap gap-1.5">
                {([["This quarter", new Date(n.getFullYear(), qm, 1), new Date(n.getFullYear(), qm + 3, 0)], ["Next quarter", new Date(n.getFullYear(), qm + 3, 1), new Date(n.getFullYear(), qm + 6, 0)],
                   ["This month", new Date(n.getFullYear(), n.getMonth(), 1), new Date(n.getFullYear(), n.getMonth() + 1, 0)], ["This year", new Date(n.getFullYear(), 0, 1), new Date(n.getFullYear(), 11, 31)]] as const).map(([t, a, z]) => (
                  <Button key={t} type="button" size="sm" variant={v.period_start === iso(a) && v.period_end === iso(z) ? "secondary" : "outline"} onClick={() => setPeriod(a, z)}>{t}</Button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Input type="date" aria-label="Starts" value={v.period_start ?? ""} onChange={(e) => set({ period_start: e.target.value })} />
                <Input type="date" aria-label="Ends" value={v.period_end ?? ""} onChange={(e) => set({ period_end: e.target.value })} />
              </div>
              {overlap && <p className="text-xs font-medium text-chart-3">“{overlap.title}” covers some of the same dates for this funder, so the same expenses would count in both.</p>}
            </div>
            <div className="grid gap-1.5"><Label htmlFor="bu_cur">Allocated in</Label><SelectField id="bu_cur" value={v.currency ?? "KES"} options={CURRENCIES} onChange={(c) => set({ currency: c })} /></div>
            {v.currency !== "KES" ? (
              <div className="grid grid-cols-2 gap-2">
                <div className="grid gap-1.5"><Label htmlFor="bu_orig">Amount ({v.currency})</Label><Input id="bu_orig" type="number" min={0} step="any" value={v.original_amount ?? ""} onChange={(e) => set({ original_amount: e.target.value, ...(v.exchange_rate ? { amount: String(Math.round(Number(e.target.value) * Number(v.exchange_rate))) } : {}) })} /></div>
                <div className="grid gap-1.5"><Label htmlFor="bu_rate">Rate (KES)</Label><Input id="bu_rate" type="number" min={0} step="any" value={v.exchange_rate ?? ""} onChange={(e) => set({ exchange_rate: e.target.value, ...(v.original_amount ? { amount: String(Math.round(Number(v.original_amount) * Number(e.target.value))) } : {}) })} /></div>
              </div>
            ) : <span className="hidden sm:block" />}
            <div className="grid gap-1.5"><Label htmlFor="bu_amount">Total allocated (KES)</Label>
              <Input id="bu_amount" type="number" min={0} step="any" value={v.amount ?? ""} placeholder={linesTotal ? String(linesTotal) : ""} onChange={(e) => set({ amount: e.target.value })} />
              <p className="text-xs text-muted-foreground">{linesTotal ? `The lines add up to ${money(linesTotal)}. ` : ""}Leave empty to use the lines' total.</p></div>
          </div>

          <div className="grid gap-2">
            <Label>Budget lines</Label>
            <p className="-mt-1 text-xs text-muted-foreground">One line per expense category. Expenses in that category count against the line.</p>
            {draft.map((l, i) => {
              const choices = EXPENSE_CATEGORY.filter((c) => c.value === l.category || !used.has(c.value))
              return (
                <div key={i} className="grid grid-cols-[1fr_auto] gap-2 rounded-lg border p-2 sm:grid-cols-[180px_1fr_130px_auto] sm:border-0 sm:p-0">
                  <div className="col-span-2 sm:col-span-1"><SelectField value={l.category} options={choices} onChange={(c) => setDraft((d) => d.map((x, j) => j === i ? { ...x, category: c, name: !x.name || x.name === label(EXPENSE_CATEGORY, x.category) ? label(EXPENSE_CATEGORY, c) : x.name } : x))} /></div>
                  <Input aria-label="Line name" value={l.name} placeholder="Name on the funder's sheet" onChange={(e) => setDraft((d) => d.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} className="col-span-2 sm:col-span-1" />
                  <Input aria-label="Amount (KES)" type="number" min={0} step="any" value={l.amount} placeholder="KES" onChange={(e) => setDraft((d) => d.map((x, j) => j === i ? { ...x, amount: e.target.value } : x))} />
                  <Button type="button" size="icon" variant="ghost" aria-label="Remove line" onClick={() => setDraft((d) => d.filter((_, j) => j !== i))}><XIcon /></Button>
                </div>
              )
            })}
            {used.size < EXPENSE_CATEGORY.length && (
              <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => {
                const c = EXPENSE_CATEGORY.find((x) => !used.has(x.value))!
                setDraft((d) => [...d, { category: c.value, name: c.label, amount: "" }])
              }}><PlusIcon /> Add line</Button>
            )}
          </div>
          <div className="grid gap-1.5"><Label htmlFor="bu_notes">Notes</Label><Textarea id="bu_notes" rows={2} value={v.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} placeholder="e.g. Grant agreement reference, reporting date" /></div>
          {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
