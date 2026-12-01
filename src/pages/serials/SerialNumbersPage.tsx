import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState, type FormEvent } from "react"
import { Link } from "react-router-dom"
import { EmptyState } from "@/components/dashboard/EmptyState.tsx"
import { RecordTable } from "@/components/dashboard/RecordTable.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { Badge } from "@/components/ui/badge.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage, SelectField, TextField } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { useDebounced } from "@/hooks/useDebounced.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import {
  generateSerialsSchema,
  serialSettingsSchema,
  type InventoryList,
  type IssuedSerialList,
  type SerialPreview,
  type SerialSettings,
} from "../../../shared/serial.ts"

const pageSize = 20
const defaultSettings: SerialSettings = {
  prefix: "ERS",
  yearFormat: "YYYY",
  startingSequence: 1,
  digitLength: 6,
  formatTemplate: "{prefix}-{year}-{sequence}",
  active: false,
}

const resultLabels = {
  ready: "Ready",
  invalid: "Invalid",
  duplicate: "Duplicate in this file",
  already_used: "Already in the inventory",
} as const

export function SerialNumbersPage() {
  const auth = useAuth()
  if (auth.user?.role === "client") return <IssuedSerials />
  return <SerialInventory />
}

function IssuedSerials() {
  const auth = useAuth()
  const [searchInput, setSearchInput] = useState("")
  const search = useDebounced(searchInput.trim())
  const [pageState, setPageState] = useState({ key: "", page: 1 })
  const filterKey = search
  if (pageState.key !== filterKey) setPageState({ key: filterKey, page: 1 })
  const page = pageState.key === filterKey ? pageState.page : 1
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  if (search) params.set("search", search)
  const issued = useQuery({
    queryKey: ["issued-serials", search, page],
    enabled: Boolean(auth.accessToken),
    queryFn: () => apiRequest<IssuedSerialList>(`/api/v1/issued-serials?${params.toString()}`, { token: auth.accessToken }),
  })
  const total = issued.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / pageSize))

  return (
    <div>
      <PageHeader title="Serial numbers" description="Serial numbers issued to individuals on your applications." />
      <div className="mt-6 grid gap-4">
        <TextField label="Search" name="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Serial, name, or reference" />
        {issued.isError ? <FormMessage tone="danger">{issued.error instanceof ApiError ? issued.error.message : "The serial numbers could not be loaded."}</FormMessage> : null}
        <RecordTable
          caption="Issued serial numbers"
          columns={[
            { header: "Serial number", cell: (row) => row.serial },
            { header: "Individual", cell: (row) => row.personName },
            { header: "Application", cell: (row) => row.reference || row.applicationCode },
            { header: "Issued", cell: (row) => formatWhen(row.assignedAt) },
          ]}
          rows={(issued.data?.items ?? []).map((item) => ({ ...item, id: item.serial }))}
          emptyTitle="No serial numbers issued"
          emptyDescription="Issued serial numbers for your individuals will appear here."
        />
        <Pager page={page} pageCount={pageCount} onPage={(next) => setPageState({ key: filterKey, page: next })} />
      </div>
    </div>
  )
}

function SerialInventory() {
  const auth = useAuth()
  const queryClient = useQueryClient()
  const [searchInput, setSearchInput] = useState("")
  const search = useDebounced(searchInput.trim())
  const [state, setState] = useState("")
  const [pageState, setPageState] = useState({ key: "", page: 1 })
  const [settings, setSettings] = useState(defaultSettings)
  const [synced, setSynced] = useState(false)
  const [count, setCount] = useState("1")
  const [preview, setPreview] = useState<SerialPreview | null>(null)
  const [payload, setPayload] = useState<{ fileName: string; contentBase64: string } | null>(null)
  const [voiding, setVoiding] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [pending, setPending] = useState(false)
  const filterKey = `${search}|${state}`
  if (pageState.key !== filterKey) setPageState({ key: filterKey, page: 1 })
  const page = pageState.key === filterKey ? pageState.page : 1
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  if (search) params.set("search", search)
  if (state) params.set("state", state)
  const inventory = useQuery({
    queryKey: ["serial-inventory", search, state, page],
    enabled: Boolean(auth.accessToken),
    queryFn: () => apiRequest<InventoryList>(`/api/v1/serial-numbers?${params.toString()}`, { token: auth.accessToken }),
  })
  if (inventory.isSuccess && !synced) {
    if (inventory.data.settings) setSettings(inventory.data.settings)
    setSynced(true)
  }
  const total = inventory.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const counts = inventory.data?.counts

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsed = serialSettingsSchema.safeParse({
      ...settings,
      startingSequence: Number(settings.startingSequence),
      digitLength: Number(settings.digitLength),
    })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the numbering format.")
      return
    }
    await run("The numbering format could not be saved.", async () => {
      const saved = await apiRequest<SerialSettings>("/api/v1/serial-numbers/settings", {
        method: "POST",
        token: auth.accessToken,
        body: parsed.data,
      })
      if (saved) setSettings(saved)
      setNotice(saved?.active ? "Numbering format saved and activated." : "Numbering format saved. Generation stays off until it is activated.")
      await queryClient.invalidateQueries({ queryKey: ["serial-inventory"] })
    })
  }

  async function generate() {
    const parsed = generateSerialsSchema.safeParse({ count: Number(count) })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Enter a quantity.")
      return
    }
    await run("The serial numbers could not be generated.", async () => {
      const result = await apiRequest<{ count: number }>("/api/v1/serial-numbers/generate", {
        method: "POST",
        token: auth.accessToken,
        body: parsed.data,
      })
      setNotice(`${result.count} serial number${result.count === 1 ? "" : "s"} added to the inventory.`)
      await queryClient.invalidateQueries({ queryKey: ["serial-inventory"] })
    })
  }

  async function readFile(file: File | undefined) {
    if (!file) return
    const lower = file.name.toLowerCase()
    if (lower.endsWith(".xls") && !lower.endsWith(".xlsx")) {
      setError("Save the spreadsheet as .xlsx or .csv.")
      return
    }
    if (!lower.endsWith(".csv") && !lower.endsWith(".xlsx")) {
      setError("Choose a .csv or .xlsx file.")
      return
    }
    setPreview(null)
    setPayload(null)
    await run("The serial number file could not be read.", async () => {
      const contentBase64 = await fileToBase64(file)
      const next = await apiRequest<SerialPreview>("/api/v1/serial-numbers/preview", {
        method: "POST",
        token: auth.accessToken,
        body: { fileName: file.name, contentBase64 },
      })
      setPreview(next)
      setPayload({ fileName: file.name, contentBase64 })
      setNotice("")
    })
  }

  async function importFile() {
    if (!payload || !preview?.canImport) return
    await run("The serial numbers could not be imported.", async () => {
      const result = await apiRequest<{ imported: number }>("/api/v1/serial-numbers/import", {
        method: "POST",
        token: auth.accessToken,
        body: payload,
      })
      setPreview(null)
      setPayload(null)
      setNotice(`${result.imported} serial number${result.imported === 1 ? "" : "s"} imported in file order.`)
      await queryClient.invalidateQueries({ queryKey: ["serial-inventory"] })
    })
  }

  async function voidSerial(serial: string) {
    await run("The serial number could not be voided.", async () => {
      await apiRequest("/api/v1/serial-numbers/void", { method: "POST", token: auth.accessToken, body: { serial } })
      setVoiding(null)
      setNotice(`${serial} is voided and will not be issued.`)
      await queryClient.invalidateQueries({ queryKey: ["serial-inventory"] })
    })
  }

  async function run(fallback: string, action: () => Promise<void>) {
    setPending(true)
    setError("")
    setNotice("")
    try {
      await action()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : fallback)
    } finally {
      setPending(false)
    }
  }

  const problems = (preview?.rows ?? []).filter((row) => row.result !== "ready").slice(0, 12)

  return (
    <div>
      <PageHeader
        title="Serial numbers"
        description="Configure a numbering format, generate or import inventory, and void numbers that should never be issued."
      />
      <div className="mt-6 grid gap-4">
        {error ? <FormMessage tone="danger">{error}</FormMessage> : null}
        {notice ? <FormMessage tone="success">{notice}</FormMessage> : null}
        <section className="grid gap-4 rounded-lg border border-border bg-card p-5 shadow-card lg:grid-cols-2">
          <form className="grid gap-3" onSubmit={(event) => void saveSettings(event)}>
            <h2 className="text-base font-semibold">Numbering format</h2>
            <TextField label="Prefix" name="prefix" value={settings.prefix} maxLength={12} onChange={(event) => setSettings({ ...settings, prefix: event.target.value })} />
            <TextField label="Starting sequence" name="startingSequence" inputMode="numeric" value={String(settings.startingSequence)} onChange={(event) => setSettings({ ...settings, startingSequence: Number(event.target.value) })} />
            <TextField label="Digit length" name="digitLength" inputMode="numeric" value={String(settings.digitLength)} onChange={(event) => setSettings({ ...settings, digitLength: Number(event.target.value) })} />
            <TextField label="Template" name="formatTemplate" value={settings.formatTemplate} hint="Use {prefix}, {year}, and {sequence} once each. The year is the current UTC year." onChange={(event) => setSettings({ ...settings, formatTemplate: event.target.value })} />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={settings.active} onChange={(event) => setSettings({ ...settings, active: event.target.checked })} />
              Active for generation
            </label>
            <Button type="submit" disabled={pending}>{pending ? "Saving" : "Save format"}</Button>
          </form>
          <div className="grid content-start gap-3">
            <h2 className="text-base font-semibold">Generate</h2>
            <p className="text-sm text-muted-foreground">Generation uses the active format and does not reuse a number that is already in the inventory.</p>
            <TextField label="Quantity" name="count" inputMode="numeric" value={count} onChange={(event) => setCount(event.target.value)} hint="1 to 500" />
            <Button type="button" variant="outline" disabled={pending || !settings.active} onClick={() => void generate()}>Generate serial numbers</Button>
            <h2 className="mt-2 text-base font-semibold">Import</h2>
            <p className="text-sm text-muted-foreground">Use one column of text values in a .csv or .xlsx file. The file is previewed before anything is added.</p>
            <input className="text-sm" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={pending} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void readFile(file) }} />
            {preview ? (
              <div className="grid gap-2 text-sm">
                <p>{preview.rows.filter((row) => row.result === "ready").length} ready of {preview.rows.length}.</p>
                {problems.map((row) => (
                  <p key={`${row.serial}-${row.result}`}>{row.serial || "(blank)"} · {resultLabels[row.result]}</p>
                ))}
                {preview.canImport ? <Button type="button" disabled={pending} onClick={() => void importFile()}>{pending ? "Importing" : "Confirm import"}</Button> : <p className="text-muted-foreground">Fix the file before importing. Nothing was added.</p>}
              </div>
            ) : null}
          </div>
        </section>
        <section className="rounded-lg border border-border bg-card p-5 shadow-card">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-base font-semibold">Inventory</h2>
            <p className="text-sm text-muted-foreground">
              {counts?.available ?? 0} available · {counts?.assigned ?? 0} assigned · {counts?.voided ?? 0} voided
            </p>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <TextField label="Search" name="inventorySearch" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} />
            <SelectField label="State" name="state" value={state} onChange={(event) => setState(event.target.value)}>
              <option value="">All states</option>
              <option value="available">Available</option>
              <option value="assigned">Assigned</option>
              <option value="voided">Voided</option>
            </SelectField>
          </div>
          {inventory.isError ? <div className="mt-3"><FormMessage tone="danger">{inventory.error instanceof ApiError ? inventory.error.message : "The inventory could not be loaded."}</FormMessage></div> : null}
          {(inventory.data?.items.length ?? 0) === 0 && inventory.isSuccess ? (
            <EmptyState title="No serial numbers yet" description="Generated and uploaded serial numbers will appear here. Assigned numbers stay unique." />
          ) : (
            <div className="mt-4 max-w-full overflow-x-auto">
              <table className="w-full min-w-[40rem] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-3 font-medium">Serial number</th>
                    <th className="py-3 font-medium">Source</th>
                    <th className="py-3 font-medium">State</th>
                    <th className="py-3 font-medium">Issued to</th>
                    <th className="py-3 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(inventory.data?.items ?? []).map((item) => (
                    <tr key={item.serial} className="border-b border-border">
                      <td className="py-3 font-medium">{item.serial}</td>
                      <td className="py-3 capitalize">{item.source}</td>
                      <td className="py-3"><Badge>{item.state}</Badge></td>
                      <td className="py-3">
                        {item.personName ? (
                          item.applicationCode ? <Link className="underline" to={`/admin/applications/${item.applicationCode}`}>{item.personName}</Link> : item.personName
                        ) : "—"}
                      </td>
                      <td className="py-3">
                        {item.state === "available" ? (
                          voiding === item.serial ? (
                            <span className="flex flex-wrap gap-2">
                              <Button size="sm" disabled={pending} onClick={() => void voidSerial(item.serial)}>Confirm void</Button>
                              <Button size="sm" variant="ghost" onClick={() => setVoiding(null)}>Cancel</Button>
                            </span>
                          ) : (
                            <Button size="sm" variant="outline" onClick={() => setVoiding(item.serial)}>Void</Button>
                          )
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={page} pageCount={pageCount} onPage={(next) => setPageState({ key: filterKey, page: next })} />
        </section>
      </div>
    </div>
  )
}

function Pager({ page, pageCount, onPage }: { page: number; pageCount: number; onPage: (page: number) => void }) {
  if (pageCount <= 1) return null
  return (
    <div className="mt-4 flex items-center gap-3 text-sm">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
      <span>Page {page} of {pageCount}</span>
      <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => onPage(page + 1)}>Next</Button>
    </div>
  )
}

function formatWhen(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(date)
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : ""
      const comma = result.indexOf(",")
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(new Error("The serial number file could not be read."))
    reader.readAsDataURL(file)
  })
}
