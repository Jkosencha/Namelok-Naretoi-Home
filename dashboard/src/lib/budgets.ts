import { label, EXPENSE_CATEGORY } from "./domain"
import { iso, type Row } from "./format"
import { givenBy } from "./funds"

// The expenses that count against a budget: paid from its funder (or from general funds when it has none)
// and spent inside its period
export const inBudget = (b: Row) => (e: Row) =>
  (b.donor_id ? e.donor_id === b.donor_id : !e.donor_id) && e.spent_on >= b.period_start && e.spent_on <= b.period_end

export type LineSummary = { id: string | null; name: string; category: string | null; allocated: number; spent: number; remaining: number; expenses: Row[] }

// Allocated, spent and remaining for a budget, line by line. Spending in a category with no line of
// its own is shown separately, so nothing paid from the funder goes unseen.
export function budgetSummary(b: Row, lines: Row[], expenses: Row[], donations: Row[] = [], donors: Row[] = []) {
  const mine = expenses.filter(inBudget(b)).sort((x, y) => (x.spent_on < y.spent_on ? -1 : 1))
  const own = lines.filter((l) => l.budget_id === b.id).sort((x, y) => x.sort_order - y.sort_order || (x.created_at < y.created_at ? -1 : 1))
  const sum = (list: Row[]) => list.reduce((t, e) => t + Number(e.amount), 0)
  const rows: LineSummary[] = own.map((l) => {
    const ex = mine.filter((e) => e.category === l.category)
    return { id: l.id, name: l.name, category: l.category, allocated: Number(l.amount), spent: sum(ex), remaining: Number(l.amount) - sum(ex), expenses: ex }
  })
  const covered = new Set(own.map((l) => l.category))
  const outside = mine.filter((e) => !covered.has(e.category))
  if (outside.length) rows.push({ id: null, name: "Not in a budget line", category: null, allocated: 0, spent: sum(outside), remaining: -sum(outside), expenses: outside })
  // The total allocated is the budget's own figure; the lines may add up to less (or more)
  const allocated = Number(b.amount) || sum(own)
  const spent = sum(mine)
  const linesTotal = sum(own)
  // Days gone, to compare spending with time
  const start = new Date(b.period_start + "T00:00:00").getTime(), end = new Date(b.period_end + "T00:00:00").getTime() + 86400000
  const nowT = Date.now()
  const timeUsed = Math.min(1, Math.max(0, (nowT - start) / (end - start)))
  const donor = b.donor_id ? donors.find((d) => d.id === b.donor_id) : null
  const received = donor ? sum(donations.filter(givenBy(donor)).filter((d) => d.received_on >= b.period_start && d.received_on <= b.period_end)) : 0
  return { rows, expenses: mine, allocated, spent, remaining: allocated - spent, linesTotal, used: allocated ? spent / allocated : 0, timeUsed, received,
    status: nowT < start ? "upcoming" : nowT >= end ? "ended" : "current" }
}

// The same length of period straight after this one (Q1 → Q2, January → February, a year → the next)
export function nextPeriod(b: Row) {
  const s = new Date(b.period_start + "T00:00:00"), e = new Date(b.period_end + "T00:00:00")
  const wholeMonths = s.getDate() === 1 && new Date(e.getFullYear(), e.getMonth(), e.getDate() + 1).getDate() === 1
  if (wholeMonths) {
    const months = (e.getFullYear() - s.getFullYear()) * 12 + e.getMonth() - s.getMonth() + 1
    return { start: iso(new Date(s.getFullYear(), s.getMonth() + months, 1)), end: iso(new Date(e.getFullYear(), e.getMonth() + months + 1, 0)) }
  }
  const days = Math.round((e.getTime() - s.getTime()) / 86400000) + 1
  return { start: iso(new Date(e.getTime() + 86400000)), end: iso(new Date(e.getTime() + days * 86400000)) }
}

// A sensible title for a period: "Q2 2026", "March 2026", "2026", or the dates
export function periodName(start: string, end: string) {
  const s = new Date(start + "T00:00:00"), e = new Date(end + "T00:00:00")
  const lastDay = new Date(e.getFullYear(), e.getMonth() + 1, 0).getDate() === e.getDate()
  if (s.getDate() === 1 && lastDay && s.getFullYear() === e.getFullYear()) {
    const months = e.getMonth() - s.getMonth() + 1
    if (months === 12) return String(s.getFullYear())
    if (months === 3 && s.getMonth() % 3 === 0) return `Q${s.getMonth() / 3 + 1} ${s.getFullYear()}`
    if (months === 1) return s.toLocaleDateString("en-GB", { month: "long", year: "numeric" })
    if (months === 6 && s.getMonth() % 6 === 0) return `${s.getMonth() ? "Second" : "First"} half of ${s.getFullYear()}`
  }
  const f = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
  return `${f(s)} to ${f(e)}`
}

// This quarter's first and last day
export function thisQuarter() {
  const n = new Date(), q = Math.floor(n.getMonth() / 3) * 3
  return { start: iso(new Date(n.getFullYear(), q, 1)), end: iso(new Date(n.getFullYear(), q + 3, 0)) }
}

// The budget line an expense falls under, if any (for the hint in the expense form)
export function lineFor(expense: Row, budgets: Row[], lines: Row[]) {
  const b = budgets.find((x) => inBudget(x)(expense))
  if (!b) return null
  const line = lines.find((l) => l.budget_id === b.id && l.category === expense.category)
  return { budget: b, line, lineName: line ? line.name : label(EXPENSE_CATEGORY, expense.category) }
}
