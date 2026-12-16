import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ErrorNote, Loading, Page } from "@/components/page"
import { useDb, useTables } from "@/lib/backend"

const GROUPS: [string, string, string[]][] = [
  ["Numbers on the website", "Years of service count from the year founded.", ["founded_year", "children_supported", "girls_rescued"]],
  ["Contact details", "Shown across the website. New messages and gifts from the website are emailed to this address.", ["phone", "email"]],
  ["M-Pesa", "For gifts in Kenya shillings. Shown on the Donate page once the paybill is filled in.", ["mpesa_paybill", "mpesa_account"]],
  ["Bank account in Kenya shillings", "Shown to donors giving in KES, once the bank and account number are filled in.",
    ["bank_name", "bank_account_name", "bank_account_number", "bank_branch", "bank_swift"]],
  ["Bank account in US dollars", "Shown to donors giving in USD, once the bank and account number are filled in.",
    ["usd_bank_name", "usd_bank_account_name", "usd_bank_account_number", "usd_bank_branch", "usd_bank_swift"]],
  ["PayPal", "Shown for both currencies once filled in.", ["paypal_email"]],
]

export function SettingsPage() {
  const db = useDb()
  const { data, error, reload } = useTables(["site_settings"], { site_settings: { order: "key", ascending: true } })
  const [values, setValues] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (data) setValues(Object.fromEntries(data.site_settings.map((s) => [s.key, s.value]))) }, [data])
  const byKey = Object.fromEntries((data?.site_settings || []).map((s) => [s.key, s]))
  async function save() {
    setSaving(true)
    try {
      for (const s of data!.site_settings) if ((values[s.key] ?? "").trim() !== s.value) await db.saveSetting(s.key, values[s.key].trim())
      toast.success("Saved. The website will show the new details.")
      reload()
    } catch (e) { toast.error("Could not save: " + (e as Error).message) }
    setSaving(false)
  }
  return (
    <Page title="Stats & details" actions={<Button onClick={save} disabled={!data || saving}>{saving ? "Saving…" : "Save changes"}</Button>}>
      {error ? <ErrorNote message={error} /> : !data ? <Loading /> : (
        <div className="grid max-w-3xl gap-5">
          {GROUPS.filter(([, , keys]) => keys.some((k) => byKey[k])).map(([title, help, keys]) => (
            <Card key={title}>
              <CardHeader><CardTitle>{title}</CardTitle><CardDescription>{help}</CardDescription></CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                {keys.filter((k) => byKey[k]).map((k) => (
                  <div key={k} className="grid gap-1.5"><Label htmlFor={"s_" + k}>{byKey[k].label}</Label>
                    <Input id={"s_" + k} value={values[k] ?? ""} inputMode={/year|supported|rescued|paybill|number/.test(k) ? "numeric" : undefined} onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} /></div>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </Page>
  )
}
