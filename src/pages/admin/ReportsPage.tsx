import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Link } from "react-router-dom"
import { EmptyState } from "@/components/dashboard/EmptyState.tsx"
import { RecordTable } from "@/components/dashboard/RecordTable.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage, SelectField, TextField } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { useDebounced } from "@/hooks/useDebounced.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { statusLabels } from "../../../shared/application.ts"
import type { ApplicationReportRow, ReportPage, SerialReportRow, SignatureReportRow } from "../../../shared/report.ts"
import { serialStates } from "../../../shared/serial.ts"
import { validationLabel, validationResults } from "../../../shared/signature.ts"

type ReportKind = "applications" | "serials" | "signatures"

const pageSize = 20

export function ReportsPage() {
  const [kind, setKind] = useState<ReportKind>("applications")
  const [searchInput, setSearchInput] = useState("")
  const search = useDebounced(searchInput.trim())
  const [status, setStatus] = useState("")
  const [state, setState] = useState("")
  const [source, setSource] = useState("")
  const [result, setResult] = useState("")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [pageState, setPageState] = useState({ key: "", page: 1 })
  const [error, setError] = useState("")
  const [exporting, setExporting] = useState(false)
  const filterKey = `${kind}|${search}|${status}|${state}|${source}|${result}|${from}|${to}`
  if (pageState.key !== filterKey) setPageState({ key: filterKey, page: 1 })
  const page = pageState.key === filterKey ? pageState.page : 1
  const auth = useAuth()
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    search,
    from,
    to,
  })
  if (kind === "applications" && status) params.set("status", status)
  if (kind === "serials") {
    if (state) params.set("state", state)
    if (source) params.set("source", source)
  }
  if (kind === "signatures" && result) params.set("result", result)
  const path = kind === "applications"
    ? "/api/v1/reports/applications"
    : kind === "serials"
      ? "/api/v1/reports/serial-numbers"
      : "/api/v1/reports/signatures"
  const report = useQuery({
    queryKey: ["reports", kind, params.toString()],
    enabled: Boolean(auth.accessToken),
    queryFn: () => apiRequest<ReportPage<ApplicationReportRow | SerialReportRow | SignatureReportRow>>(`${path}?${params.toString()}`, { token: auth.accessToken }),
  })
  const total = report.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / pageSize))

  async function exportCsv() {
    setExporting(true)
    setError("")
    const exportParams = new URLSearchParams(params)
    exportParams.set("page", "1")
    exportParams.set("pageSize", "20")
    try {
      const response = await fetch(`${path}/export?${exportParams.toString()}`, {
        headers: { Accept: "text/csv", Authorization: `Bearer ${auth.accessToken ?? ""}` },
      })
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null
        throw new ApiError(response.status, "export_failed", payload?.error?.message ?? "The report could not be exported.")
      }
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      const match = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")
      link.href = url
      link.download = match?.[1] ?? "report.csv"
      link.click()
      URL.revokeObjectURL(url)
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The report could not be exported.")
    } finally {
      setExporting(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Application, serial number, and signature records. Dates are UTC. Exports contain at most 5000 rows and never include private keys or passwords."
      />
      <div className="mt-6 grid gap-4">
        <div className="flex flex-wrap gap-2">
          <Button variant={kind === "applications" ? "primary" : "outline"} onClick={() => setKind("applications")}>Applications</Button>
          <Button variant={kind === "serials" ? "primary" : "outline"} onClick={() => setKind("serials")}>Serial numbers</Button>
          <Button variant={kind === "signatures" ? "primary" : "outline"} onClick={() => setKind("signatures")}>Signatures</Button>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <TextField label="Search" name="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} />
          <TextField label="From" name="from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          <TextField label="To" name="to" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          {kind === "applications" ? (
            <SelectField label="Status" name="status" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">All statuses</option>
              {Object.entries(statusLabels).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </SelectField>
          ) : null}
          {kind === "serials" ? (
            <>
              <SelectField label="State" name="state" value={state} onChange={(event) => setState(event.target.value)}>
                <option value="">All states</option>
                {serialStates.map((value) => <option key={value} value={value}>{value}</option>)}
              </SelectField>
              <SelectField label="Source" name="source" value={source} onChange={(event) => setSource(event.target.value)}>
                <option value="">All sources</option>
                <option value="generated">Generated</option>
                <option value="uploaded">Uploaded</option>
              </SelectField>
            </>
          ) : null}
          {kind === "signatures" ? (
            <SelectField label="Result" name="result" value={result} onChange={(event) => setResult(event.target.value)}>
              <option value="">All results</option>
              {validationResults.map((value) => <option key={value} value={value}>{validationLabel(value)}</option>)}
            </SelectField>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">{total} matching {total === 1 ? "row" : "rows"}.</p>
          <Button variant="outline" disabled={exporting || total === 0} onClick={() => void exportCsv()}>
            {exporting ? "Exporting" : "Export CSV"}
          </Button>
        </div>
        {error ? <FormMessage tone="danger">{error}</FormMessage> : null}
        {report.isError ? <FormMessage tone="danger">{report.error instanceof ApiError ? report.error.message : "The report could not be loaded."}</FormMessage> : null}
        {kind === "applications" ? <ApplicationTable rows={(report.data?.items ?? []) as ApplicationReportRow[]} ready={report.isSuccess} /> : null}
        {kind === "serials" ? <SerialTable rows={(report.data?.items ?? []) as SerialReportRow[]} ready={report.isSuccess} /> : null}
        {kind === "signatures" ? <SignatureTable rows={(report.data?.items ?? []) as SignatureReportRow[]} ready={report.isSuccess} /> : null}
        {pageCount > 1 ? (
          <div className="flex items-center gap-3 text-sm">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPageState({ key: filterKey, page: page - 1 })}>Previous</Button>
            <span>Page {page} of {pageCount}</span>
            <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => setPageState({ key: filterKey, page: page + 1 })}>Next</Button>
          </div>
        ) : null}
      </div>
    </div>
  )
}

function ApplicationTable({ rows, ready }: { rows: ApplicationReportRow[]; ready: boolean }) {
  if (ready && rows.length === 0) return <EmptyState title="No applications in this report" description="Submitted and draft applications that match the filters will appear here." />
  return (
    <RecordTable
      caption="Application report"
      columns={[
        { header: "Reference", cell: (row) => row.reference ?? "Draft" },
        { header: "Status", cell: (row) => statusLabels[row.status] },
        { header: "Client", cell: (row) => row.clientName },
        { header: "Individuals", cell: (row) => String(row.personCount) },
        { header: "Updated", cell: (row) => formatWhen(row.updatedAt) },
      ]}
      rows={rows.map((row) => ({ ...row, id: row.code }))}
      emptyTitle="No applications in this report"
      emptyDescription="Submitted and draft applications that match the filters will appear here."
    />
  )
}

function SerialTable({ rows, ready }: { rows: SerialReportRow[]; ready: boolean }) {
  if (ready && rows.length === 0) return <EmptyState title="No serial numbers in this report" description="Generated and uploaded serial numbers that match the filters will appear here." />
  return (
    <div className="max-w-full overflow-x-auto">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <thead>
          <tr className="border-b border-border text-muted-foreground">
            <th className="py-3 font-medium">Serial number</th>
            <th className="py-3 font-medium">State</th>
            <th className="py-3 font-medium">Individual</th>
            <th className="py-3 font-medium">Application</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.serial} className="border-b border-border">
              <td className="py-3 font-medium">{row.serial}</td>
              <td className="py-3 capitalize">{row.state}</td>
              <td className="py-3">{row.personName ?? "—"}</td>
              <td className="py-3">
                {row.applicationCode ? <Link className="underline" to={`/admin/applications/${row.applicationCode}`}>{row.reference ?? "Application"}</Link> : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function SignatureTable({ rows, ready }: { rows: SignatureReportRow[]; ready: boolean }) {
  if (ready && rows.length === 0) return <EmptyState title="No signatures in this report" description="Signature history that matches the filters will appear here." />
  return (
    <RecordTable
      caption="Signature report"
      columns={[
        { header: "Application", cell: (row) => row.reference ?? row.applicationCode },
        { header: "Signer", cell: (row) => row.signerName },
        { header: "Result", cell: (row) => validationLabel(row.validationResult) },
        { header: "Signed", cell: (row) => formatWhen(row.signedAt) },
      ]}
      rows={rows.map((row) => ({ ...row, id: row.code }))}
      emptyTitle="No signatures in this report"
      emptyDescription="Signature history that matches the filters will appear here."
    />
  )
}

function formatWhen(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(date)
}
