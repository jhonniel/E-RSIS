import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { EmptyState } from "@/components/dashboard/EmptyState.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { Badge } from "@/components/ui/badge.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage, TextField } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { useDebounced } from "@/hooks/useDebounced.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { statusLabels, type FinalList, type FinalView } from "../../../shared/application.ts"

const pageSize = 20

const queues: Record<FinalView, { title: string; description: string; emptyTitle: string; emptyDescription: string }> = {
  queue: {
    title: "Final review",
    description: "Applications a verifier has forwarded and nobody has claimed.",
    emptyTitle: "Nothing waiting for final review",
    emptyDescription: "Forwarded applications will appear here.",
  },
  review: {
    title: "In review",
    description: "Applications you have claimed and have not yet decided.",
    emptyTitle: "Nothing under final review",
    emptyDescription: "Applications you are reviewing will appear here.",
  },
  returned: {
    title: "Returned",
    description: "Applications you sent back to a verifier or to the client.",
    emptyTitle: "No returns",
    emptyDescription: "Applications sent back for correction will appear here.",
  },
  approved: {
    title: "Approved",
    description: "Applications you approved. Open one that is waiting for signature to sign it.",
    emptyTitle: "No approvals yet",
    emptyDescription: "Finally approved applications will appear here.",
  },
  signature: {
    title: "Signatures",
    description: "Approved applications waiting for a cryptographic signature. Open an application to sign its official PDF.",
    emptyTitle: "No signing work",
    emptyDescription: "Applications waiting for a signature will appear here.",
  },
  serial: {
    title: "Serial issuance",
    description: "Applications waiting for one unique serial number per individual. Open an application to issue them.",
    emptyTitle: "Nothing waiting for a serial number",
    emptyDescription: "Applications ready for serial issuance will appear here.",
  },
}

export function FinalQueuePage({ view }: { view: FinalView | "switch" }) {
  const [params, setParams] = useSearchParams()
  const selected: FinalView = view === "switch" ? (params.get("view") === "review" ? "review" : "queue") : view
  const copy = queues[selected]
  const auth = useAuth()
  const [searchInput, setSearchInput] = useState("")
  const search = useDebounced(searchInput.trim())
  const [pageState, setPageState] = useState({ key: "", page: 1 })
  const filterKey = `${selected}|${search}`
  if (pageState.key !== filterKey) setPageState({ key: filterKey, page: 1 })
  const page = pageState.key === filterKey ? pageState.page : 1
  const query = new URLSearchParams({ view: selected, page: String(page), pageSize: String(pageSize) })
  if (search) query.set("search", search)

  const applications = useQuery({
    queryKey: ["final-applications", selected, search, page],
    enabled: Boolean(auth.accessToken),
    queryFn: () => apiRequest<FinalList>(`/api/v1/final-verifier/applications?${query.toString()}`, { token: auth.accessToken }),
  })
  const total = applications.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / pageSize))

  return (
    <div>
      <PageHeader title={copy.title} description={copy.description} />
      {view === "switch" ? (
        <div className="mb-4 flex flex-wrap gap-2">
          <Button variant={selected === "queue" ? "primary" : "outline"} onClick={() => setParams({ view: "queue" })}>Waiting</Button>
          <Button variant={selected === "review" ? "primary" : "outline"} onClick={() => setParams({ view: "review" })}>In review</Button>
        </div>
      ) : null}
      <section className="rounded-lg border border-border bg-card p-5 shadow-card">
        <TextField label="Search" name="search" value={searchInput} placeholder="Reference or name" onChange={(event) => setSearchInput(event.target.value)} />
        <div className="mt-5">
          {applications.isPending ? <p className="text-sm text-muted-foreground">Loading applications</p> : null}
          {applications.isError ? (
            <div className="grid justify-items-start gap-3">
              <FormMessage tone="danger">
                {applications.error instanceof ApiError ? applications.error.message : "Applications could not be loaded."}
              </FormMessage>
              <Button variant="outline" onClick={() => void applications.refetch()}>Try again</Button>
            </div>
          ) : null}
          {applications.isSuccess && applications.data.items.length === 0 ? (
            <EmptyState title={search ? "No matching applications" : copy.emptyTitle} description={search ? "No applications match this search." : copy.emptyDescription} />
          ) : null}
          {applications.isSuccess && applications.data.items.length > 0 ? (
            <div className="max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label={copy.title}>
              <table className="w-full min-w-[40rem] text-left text-sm">
                <caption className="sr-only">{copy.title}</caption>
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="px-1 py-3 font-medium" scope="col">Reference</th>
                    <th className="px-1 py-3 font-medium" scope="col">Status</th>
                    <th className="px-1 py-3 font-medium" scope="col">Individuals</th>
                    <th className="px-1 py-3 font-medium" scope="col">Documents</th>
                    <th className="px-1 py-3 font-medium" scope="col">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {applications.data.items.map((item) => (
                    <tr key={item.code} className="border-b border-border last:border-0">
                      <td className="px-1 py-3">
                        <Link className="font-medium text-primary underline-offset-4 hover:underline" to={`/final-verifier/applications/${item.code}`}>
                          {item.reference ?? "Submitted application"}
                        </Link>
                      </td>
                      <td className="px-1 py-3"><Badge tone="info">{statusLabels[item.status]}</Badge></td>
                      <td className="px-1 py-3">{item.personCount}</td>
                      <td className="px-1 py-3">{item.documentCount}</td>
                      <td className="px-1 py-3">{formatWhen(item.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
        {applications.isSuccess && total > pageSize ? (
          <div className="mt-4 flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">Page {page} of {pageCount}</p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPageState({ key: filterKey, page: page - 1 })}>Previous</Button>
              <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => setPageState({ key: filterKey, page: page + 1 })}>Next</Button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  )
}

function formatWhen(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}
