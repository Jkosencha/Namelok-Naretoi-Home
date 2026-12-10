import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { Link } from "react-router-dom"
import { ChevronLeftIcon, ChevronRightIcon, EyeIcon, EyeOffIcon, PencilIcon, PlayIcon, PrinterIcon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ErrorNote, Loading, Page } from "@/components/page"
import { useDb, useTables } from "@/lib/backend"
import { EXPENSE_CATEGORY, isCurrent, label } from "@/lib/domain"
import { iso, money, siteImg, type Row } from "@/lib/format"

// Brand colours, fixed so the deck always looks the same (it is a document, not part of the dashboard theme)
const NAVY = "#13324a", BLUE = "#2b5577", AMBER = "#f5a623", INK = "#1f2d3a", MUTED = "#5b6b78", PAPER = "#f6f8fb", CARD = "#e4edf6"
const HIDDEN_KEY = "namelok-pitch-hidden"
const readHidden = (): string[] => { try { return JSON.parse(localStorage.getItem(HIDDEN_KEY) || "[]") } catch { return [] } }

type Slide = { id: string; name: string; ready: boolean; why?: string; body: ReactNode }

// One 16:9 slide. Sizes are in "cqw" (hundredths of the slide's width), so it looks the same at any size.
function Frame({ children, dark, image, className = "" }: { children: ReactNode; dark?: boolean; image?: string; className?: string }) {
  return (
    <div className={"pitch-slide relative aspect-video w-full overflow-hidden [container-type:inline-size] " + className}
      style={{ background: dark ? NAVY : PAPER, color: dark ? "#fff" : INK, fontFamily: "inherit" }}>
      {image && <img src={image} alt="" className="absolute inset-0 size-full object-cover" />}
      {image && <div className="absolute inset-0" style={{ background: `linear-gradient(90deg, ${NAVY}f2 0%, ${NAVY}d9 45%, ${NAVY}40 100%)` }} />}
      <div className="relative flex size-full flex-col" style={{ padding: "5cqw 6cqw" }}>{children}</div>
    </div>
  )
}
const Title = ({ children, light }: { children: ReactNode; light?: boolean }) => (
  <h2 className="font-bold leading-tight" style={{ fontSize: "3.6cqw", color: light ? "#fff" : NAVY, marginBottom: "0.6cqw" }}>{children}</h2>
)
const Bar = () => <span className="block rounded-full" style={{ width: "6cqw", height: "0.45cqw", background: AMBER, marginBottom: "2.4cqw" }} />
const Foot = ({ org }: { org: string }) => <p className="mt-auto" style={{ fontSize: "1.05cqw", color: MUTED }}>{org}</p>
const Big = ({ n, text, dark }: { n: string; text: string; dark?: boolean }) => (
  <div className="rounded-[0.6cqw]" style={{ background: dark ? "#ffffff14" : CARD, padding: "2cqw 2.2cqw" }}>
    <p className="font-bold leading-none" style={{ fontSize: "4.4cqw", color: dark ? AMBER : BLUE }}>{n}</p>
    <p style={{ fontSize: "1.35cqw", marginTop: "0.9cqw", color: dark ? "#ffffffcc" : MUTED }}>{text}</p>
  </div>
)
const fmt = (n: number) => n.toLocaleString("en-GB")
const shortMoney = (n: number) => (n >= 1e6 ? `KES ${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `KES ${Math.round(n / 1000)}K` : money(n))

export function PitchDeckPage() {
  const db = useDb()
  const { data, error } = useTables(["site_settings", "org_profile", "board_members", "children", "child_courses", "outreach_visits", "distributions", "donations", "expenses", "stories", "sponsorships"],
    { site_settings: { order: "key", ascending: true }, org_profile: { order: "key", ascending: true }, board_members: { order: "sort_order", ascending: true }, stories: { order: "sort_order", ascending: true } })
  const [hidden, setHidden] = useState<string[]>(readHidden)
  const [present, setPresent] = useState<number | null>(null)
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [since] = useState(() => { const d = new Date(); d.setFullYear(d.getFullYear() - 1); return iso(d) })
  useEffect(() => { try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden)) } catch { /* private browsing: just don't remember */ } }, [hidden])
  const p = useMemo(() => Object.fromEntries((data?.org_profile || []).map((r) => [r.key, r.value])), [data])
  const set = useMemo(() => Object.fromEntries((data?.site_settings || []).map((r) => [r.key, r.value])), [data])
  useEffect(() => {
    if (!data) return
    db.privateUrls([p.director_photo_path, ...data.board_members.map((m) => m.photo_path)]).then(setUrls).catch(() => setUrls({}))
  }, [data, db, p.director_photo_path])

  const slides: Slide[] = useMemo(() => {
    if (!data) return []
    const org = p.org_name || "Namelok Naretoi Home"
    const founded = Number(set.founded_year) || 1991
    const years = new Date().getFullYear() - founded
    const kids = data.children
    const current = kids.filter(isCurrent)
    const recent = <T extends Row>(list: T[], key: string) => list.filter((r) => r[key] >= since)
    const visits = recent(data.outreach_visits, "visit_date").filter((v) => v.visit_date <= iso(new Date()))
    const pupils = visits.reduce((t, v) => t + Number(v.girls_reached) + Number(v.boys_reached), 0)
    const pads = recent(data.distributions, "distributed_on").filter((d) => d.item === "pads").reduce((t, d) => t + Number(d.quantity), 0)
    const received = recent(data.donations, "received_on").reduce((t, d) => t + Number(d.amount), 0)
    const spentList = recent(data.expenses, "spent_on")
    const spent = spentList.reduce((t, e) => t + Number(e.amount), 0)
    const totals: Record<string, number> = {}
    for (const e of spentList) totals[e.category] = (totals[e.category] || 0) + Number(e.amount)
    const byCat: [string, number][] = Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 6)
    const withReceipt = spentList.length ? Math.round((spentList.filter((e) => e.receipt_path).length / spentList.length) * 100) : 0
    const sponsored = new Set(data.sponsorships.filter((s) => !s.ended_on || s.ended_on >= iso(new Date())).map((s) => s.child_id)).size
    const atCollege = kids.filter((c) => c.status === "at_campus").length, finished = kids.filter((c) => c.status === "graduated").length, home = kids.filter((c) => c.status === "reintegrated").length
    const courses = [...new Set(data.child_courses.map((c) => c.course))].slice(0, 6)
    const stories = data.stories.filter((s) => s.published).sort((a, b) => Number(b.featured) - Number(a.featured) || a.sort_order - b.sort_order).slice(0, 3)
    const ways = [set.mpesa_paybill && `M-Pesa paybill ${set.mpesa_paybill}${set.mpesa_account ? `, account ${set.mpesa_account}` : ""}`,
      set.bank_account_number && `${set.bank_name || "Bank"}: ${set.bank_account_name ? set.bank_account_name + ", " : ""}account ${set.bank_account_number}${set.bank_swift ? `, SWIFT ${set.bank_swift}` : ""}`,
      set.paypal_email && `PayPal: ${set.paypal_email}`].filter(Boolean) as string[]

    return [
      { id: "cover", name: "Cover", ready: true, body: (
        <Frame dark image="../images/aboutUs.jpg">
          <img src="../images/logo.png" alt="" style={{ width: "7cqw" }} />
          <div className="mt-auto max-w-[60%]">
            <p className="font-bold leading-[1.05]" style={{ fontSize: "5.6cqw" }}>{org}</p>
            <p style={{ fontSize: "2.1cqw", marginTop: "1.4cqw", color: "#ffffffdd" }}>{p.tagline || "Care, protection and opportunity for every child."}</p>
            <p style={{ fontSize: "1.4cqw", marginTop: "2.4cqw", color: AMBER, fontWeight: 600 }}>{p.address || "Narok, Kenya"} · caring for children since {founded}</p>
          </div>
        </Frame>) },
      { id: "need", name: "Why we exist", ready: true, body: (
        <Frame>
          <Title>Why Namelok exists</Title><Bar />
          <div className="grid grid-cols-3" style={{ gap: "2.2cqw" }}>
            {[["Children with disabilities, hidden away", "In Maasai communities around Narok, many children living with disabilities were ignored, stigmatised and denied the chance to live a full life."],
              ["Girls at risk of FGM and early marriage", "Girls are cut and married off young, sometimes for money, and their schooling ends."],
              ["Children from vulnerable homes", "Families who cannot keep their children safe, fed, well or in school."]].map(([h, t]) => (
              <div key={h} className="rounded-[0.6cqw] bg-[#e4edf6]" style={{ padding: "2.4cqw", borderTop: `0.45cqw solid ${AMBER}` }}>
                <p className="font-bold" style={{ fontSize: "1.8cqw", color: NAVY, lineHeight: 1.25 }}>{h}</p>
                <p style={{ fontSize: "1.4cqw", color: MUTED, marginTop: "1.2cqw", lineHeight: 1.5 }}>{t}</p>
              </div>))}
          </div>
          <Foot org={org} />
        </Frame>) },
      { id: "story", name: "Our story", ready: true, body: (
        <Frame>
          <div className="grid size-full grid-cols-[1.15fr_1fr]" style={{ gap: "4cqw" }}>
            <div className="flex flex-col">
              <Title>Our story, since {founded}</Title><Bar />
              {[`${p.director_name || "Franciska"} and a small team went from house to house to find children with disabilities who were hidden away, working with chiefs and community leaders when parents resisted.`,
                "Each child was taken to hospital for surgery, then rehabilitation and follow-up, then enrolled in school, with Namelok as their home for as long as they needed it.",
                "Today Namelok also protects girls rescued from FGM and early marriage, referred by chiefs, District Officers and the courts, and runs talks in schools across Narok."].map((t) => (
                <p key={t} style={{ fontSize: "1.55cqw", lineHeight: 1.55, marginBottom: "1.3cqw" }}>{t}</p>))}
              <Foot org={org} />
            </div>
            <img src="../images/aboutUs3.jpg" alt="" className="size-full rounded-[0.6cqw] object-cover" />
          </div>
        </Frame>) },
      { id: "programmes", name: "What we do", ready: true, body: (
        <Frame>
          <Title>What we do</Title><Bar />
          <div className="grid grid-cols-5" style={{ gap: "1.4cqw" }}>
            {[["Disability rehabilitation", "Surgery, physiotherapy, mobility aids and follow-up care."], ["Inclusive education", "Scholarships and support in special needs and mainstream schools."],
              ["Rescue of girls", "Safety, counselling and schooling for girls escaping FGM and early marriage."], ["A safe home", "Daily care, safety and belonging at the home in Narok."],
              ["Community outreach", "School talks on rights, hygiene and staying in school, with pads and books."]].map(([h, t], i) => (
              <div key={h} className="rounded-[0.6cqw] bg-[#e4edf6]" style={{ padding: "2cqw 1.6cqw" }}>
                <p className="font-bold" style={{ fontSize: "2.6cqw", color: AMBER, lineHeight: 1 }}>{String(i + 1).padStart(2, "0")}</p>
                <p className="font-bold" style={{ fontSize: "1.55cqw", color: NAVY, marginTop: "1.2cqw", lineHeight: 1.25 }}>{h}</p>
                <p style={{ fontSize: "1.25cqw", color: MUTED, marginTop: "0.9cqw", lineHeight: 1.5 }}>{t}</p>
              </div>))}
          </div>
          <Foot org={org} />
        </Frame>) },
      { id: "impact", name: "Impact in numbers", ready: true, body: (
        <Frame dark>
          <Title light>Our impact</Title><Bar />
          <div className="grid grid-cols-3" style={{ gap: "1.6cqw" }}>
            <Big dark n={String(years)} text={`years of care, since ${founded}`} />
            <Big dark n={`${set.children_supported || "350"}+`} text="children supported" />
            <Big dark n={`${set.girls_rescued || "50"}+`} text="girls rescued from FGM and early marriage" />
            <Big dark n={fmt(current.length)} text={`children in our care today${sponsored ? `, ${sponsored} of them sponsored` : ""}`} />
            <Big dark n={fmt(pupils)} text={`pupils reached at ${visits.length} school visit${visits.length === 1 ? "" : "s"} in the last 12 months`} />
            <Big dark n={fmt(pads)} text="sanitary pads handed out in the last 12 months" />
          </div>
          <p className="mt-auto" style={{ fontSize: "1.05cqw", color: "#ffffff99" }}>Figures from Namelok's records, {new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.</p>
        </Frame>) },
      { id: "now", name: "Where they are now", ready: atCollege + finished + courses.length > 0, why: "No children are recorded at college, finished school or with courses yet.", body: (
        <Frame>
          <Title>Where our children are now</Title><Bar />
          <div className="grid grid-cols-[1fr_1.2fr]" style={{ gap: "3cqw" }}>
            <div className="grid content-start" style={{ gap: "1.4cqw" }}>
              <Big n={fmt(atCollege)} text="at university, college or polytechnic" />
              <Big n={fmt(finished)} text="finished school with our support" />
              {home > 0 && <Big n={fmt(home)} text="safely back with their families" />}
            </div>
            {courses.length > 0 && (
              <div className="rounded-[0.6cqw] bg-[#e4edf6]" style={{ padding: "2.4cqw" }}>
                <p className="font-bold" style={{ fontSize: "1.7cqw", color: NAVY, marginBottom: "1.4cqw" }}>Courses our young people study and have finished</p>
                {courses.map((c) => <p key={c} style={{ fontSize: "1.45cqw", padding: "0.8cqw 0", borderTop: "1px solid #13324a1a" }}>{c}</p>)}
              </div>
            )}
          </div>
          <Foot org={org} />
        </Frame>) },
      { id: "stories", name: "Stories", ready: stories.length > 0, why: "No stories are published on the website yet.", body: (
        <Frame>
          <Title>Real lives, real change</Title><Bar />
          <div className="grid" style={{ gridTemplateColumns: `repeat(${Math.max(stories.length, 1)}, 1fr)`, gap: "2cqw" }}>
            {stories.map((s) => (
              <div key={s.id} className="overflow-hidden rounded-[0.6cqw] bg-[#e4edf6]">
                {s.image_url && <img src={siteImg(s.image_url)} alt="" className="w-full object-cover" style={{ height: "13cqw" }} />}
                <div style={{ padding: "1.6cqw" }}>
                  <p className="font-bold" style={{ fontSize: "1.65cqw", color: NAVY, lineHeight: 1.25 }}>{s.title}</p>
                  {s.child_name && <p style={{ fontSize: "1.15cqw", color: AMBER, fontWeight: 600, marginTop: "0.5cqw" }}>{[s.child_name, s.age].filter(Boolean).join(", ")}</p>}
                  <p style={{ fontSize: "1.25cqw", color: MUTED, marginTop: "0.8cqw", lineHeight: 1.5 }}>{s.summary}</p>
                </div>
              </div>))}
          </div>
          <Foot org={org} />
        </Frame>) },
      { id: "money", name: "Money accounted for", ready: spentList.length > 0, why: "No expenses are recorded in the last 12 months.", body: (
        <Frame>
          <Title>Every shilling accounted for</Title><Bar />
          <div className="grid grid-cols-[0.8fr_1.2fr]" style={{ gap: "3cqw" }}>
            <div className="grid content-start" style={{ gap: "1.4cqw" }}>
              <Big n={shortMoney(received)} text="received from donors in the last 12 months" />
              <Big n={shortMoney(spent)} text="spent on the children and programmes" />
              <Big n={`${withReceipt}%`} text="of expenses have a receipt on file" />
            </div>
            <div className="rounded-[0.6cqw] bg-[#e4edf6]" style={{ padding: "2.4cqw" }}>
              <p className="font-bold" style={{ fontSize: "1.7cqw", color: NAVY, marginBottom: "1.6cqw" }}>Where the money went</p>
              {byCat.map(([cat, n]) => (
                <div key={cat} style={{ marginBottom: "1.3cqw" }}>
                  <div className="flex justify-between" style={{ fontSize: "1.3cqw" }}><span>{label(EXPENSE_CATEGORY, cat)}</span><span className="font-semibold">{shortMoney(n)} · {Math.round((n / spent) * 100)}%</span></div>
                  <div className="rounded-full" style={{ height: "0.7cqw", background: "#c9d6e3", marginTop: "0.5cqw" }}><div className="h-full rounded-full" style={{ width: `${(n / byCat[0][1]) * 100}%`, background: BLUE }} /></div>
                </div>))}
            </div>
          </div>
          <Foot org={org} />
        </Frame>) },
      { id: "leadership", name: "Leadership", ready: !!(p.director_name || data.board_members.length), why: "Add the Director and board on the Organisation page.", body: (
        <Frame>
          <Title>Leadership</Title><Bar />
          <div className="grid grid-cols-[1.1fr_1fr]" style={{ gap: "3cqw" }}>
            <div className="flex rounded-[0.6cqw] bg-[#e4edf6]" style={{ padding: "2.4cqw", gap: "2cqw" }}>
              {urls[p.director_photo_path] && <img src={urls[p.director_photo_path]} alt="" className="shrink-0 rounded-[0.6cqw] object-cover" style={{ width: "13cqw", height: "15cqw" }} />}
              <div>
                <p className="font-bold" style={{ fontSize: "2cqw", color: NAVY }}>{p.director_name}</p>
                <p style={{ fontSize: "1.3cqw", color: AMBER, fontWeight: 600 }}>{p.director_title}</p>
                {p.director_bio && <p style={{ fontSize: "1.3cqw", color: MUTED, marginTop: "1.2cqw", lineHeight: 1.55 }}>{p.director_bio}</p>}
              </div>
            </div>
            {data.board_members.length > 0 && (
              <div className="rounded-[0.6cqw] bg-[#e4edf6]" style={{ padding: "2.4cqw" }}>
                <p className="font-bold" style={{ fontSize: "1.7cqw", color: NAVY, marginBottom: "1cqw" }}>The board</p>
                {data.board_members.slice(0, 7).map((m) => (
                  <div key={m.id} className="flex items-center" style={{ gap: "1.2cqw", padding: "0.8cqw 0", borderTop: "1px solid #13324a1a" }}>
                    {urls[m.photo_path] && <img src={urls[m.photo_path]} alt="" className="shrink-0 rounded-full object-cover" style={{ width: "3.2cqw", height: "3.2cqw" }} />}
                    <p style={{ fontSize: "1.35cqw" }}><span className="font-semibold">{m.full_name}</span>{m.role && <span style={{ color: MUTED }}> · {m.role}</span>}</p>
                  </div>))}
              </div>
            )}
          </div>
          <Foot org={org} />
        </Frame>) },
      { id: "ask", name: "How you can help", ready: true, body: (
        <Frame dark image="../images/namelokBG2.jpg">
          <Title light>How you can help</Title><Bar />
          <p className="max-w-[62%]" style={{ fontSize: "2.1cqw", lineHeight: 1.45 }}>{p.funding_ask || "Sponsor a child's schooling, fund medical care and rehabilitation, or support our work in schools. Every gift goes directly to a child's care, schooling or safety."}</p>
          <div className="mt-auto grid max-w-[62%]" style={{ gap: "0.6cqw", fontSize: "1.35cqw" }}>
            {ways.map((w) => <p key={w}>{w}</p>)}
            <p style={{ color: AMBER, fontWeight: 700, fontSize: "1.6cqw", marginTop: "1cqw" }}>{[set.phone && `Call ${set.phone}`, set.email].filter(Boolean).join(" · ")}</p>
            {p.website && <p style={{ color: "#ffffffcc" }}>{p.website.replace(/^https?:\/\//, "")}{p.registration ? ` · ${p.registration}` : ""}</p>}
          </div>
        </Frame>) },
    ]
  }, [data, p, set, urls, since])

  const shown = slides.filter((s) => s.ready && !hidden.includes(s.id))
  const step = useCallback((d: number) => setPresent((i) => (i == null ? i : Math.min(shown.length - 1, Math.max(0, i + d)))), [shown.length])
  useEffect(() => {
    if (present == null) return
    const key = (e: KeyboardEvent) => {
      if (["ArrowRight", "PageDown", " "].includes(e.key)) { e.preventDefault(); step(1) }
      if (["ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); step(-1) }
      if (e.key === "Escape") setPresent(null)
    }
    addEventListener("keydown", key)
    return () => removeEventListener("keydown", key)
  }, [present, step])
  // Leaving full screen (Esc in the browser) ends the presentation too
  useEffect(() => { const off = () => { if (!document.fullscreenElement) setPresent(null) }; document.addEventListener("fullscreenchange", off); return () => document.removeEventListener("fullscreenchange", off) }, [])
  const start = () => { setPresent(0); document.documentElement.requestFullscreen?.().catch(() => {}) }
  const stop = () => { setPresent(null); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}) }

  return (
    <Page title="Pitch deck" actions={<>
      <Button variant="outline" asChild><Link to="/organisation"><PencilIcon /> Edit the words</Link></Button>
      <Button variant="outline" onClick={() => window.print()} disabled={!shown.length}><PrinterIcon /> Save as PDF</Button>
      <Button onClick={start} disabled={!shown.length}><PlayIcon /> Present</Button></>}>
      {error ? <ErrorNote message={error} /> : !data ? <Loading /> : (
        <>
          <p className="max-w-3xl text-sm text-muted-foreground">Built from your records just now, so the numbers are always current. It shows only totals, the Director and board, and stories and photos that are already public on the website. Hide any slide you don't need for this meeting.</p>
          <div className="report-doc pitch-deck grid gap-6">
            {slides.map((s, i) => {
              const off = hidden.includes(s.id)
              return (
                <section key={s.id} className={"pitch-entry grid gap-2 " + (!s.ready || off ? "pitch-skip" : "")}>
                  <div className="pitch-tools flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{i + 1}. {s.name}</span>
                    {!s.ready ? <span className="text-muted-foreground">· skipped: {s.why}</span>
                      : <Button size="sm" variant="ghost" onClick={() => setHidden((h) => (off ? h.filter((x) => x !== s.id) : [...h, s.id]))}>{off ? <><EyeIcon /> Show</> : <><EyeOffIcon /> Hide</>}</Button>}
                  </div>
                  <div className={"overflow-hidden rounded-xl border shadow-sm " + (!s.ready || off ? "opacity-40" : "")}>{s.body}</div>
                </section>
              )
            })}
          </div>
        </>
      )}
      {present != null && shown[present] && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black" onClick={(e) => step(e.clientX > innerWidth / 2 ? 1 : -1)}>
          <div style={{ width: "min(100vw, calc(100vh * 16 / 9))" }}>{shown[present].body}</div>
          <div className="absolute bottom-4 right-4 flex items-center gap-2 rounded-full bg-white/10 px-2 py-1 text-sm text-white" onClick={(e) => e.stopPropagation()}>
            <Button size="icon" variant="ghost" className="text-white hover:bg-white/20 hover:text-white" aria-label="Previous slide" onClick={() => step(-1)}><ChevronLeftIcon /></Button>
            <span className="tabular-nums">{present + 1} / {shown.length}</span>
            <Button size="icon" variant="ghost" className="text-white hover:bg-white/20 hover:text-white" aria-label="Next slide" onClick={() => step(1)}><ChevronRightIcon /></Button>
            <Button size="icon" variant="ghost" className="text-white hover:bg-white/20 hover:text-white" aria-label="End presentation" onClick={stop}><XIcon /></Button>
          </div>
        </div>
      )}
    </Page>
  )
}
