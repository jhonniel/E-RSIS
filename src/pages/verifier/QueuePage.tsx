import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Link } from "react-router-dom"
import { EmptyState } from "@/components/dashboard/EmptyState.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { Badge } from "@/components/ui/badge.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage, TextField } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { useDebounced } from "@/hooks/useDebounced.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { statusLabels, type VerifierList, type VerifierView } from "../../../shared/application.ts"

const pageSize = 20

const queues: Record<VerifierView, { title: string; description: string; emptyTitle: string; emptyDescription: string }> = {
  queue: {
    title: "Queue",
    description: "Submitted applications waiting for a verifier to start the review.",
    emptyTitle: "Queue is clear",
    emptyDescription: "Applications waiting for verification will appear here.",
  },
  review: {
    title: "Under review",
    description: "Applications you have claimed and have not yet returned or forwarded.",
    emptyTitle: "Nothing under review",
    emptyDescription: "Applications you are currently reviewing will appear here.",
  },
  returned: {
    title: "Returned",
    description: "Applications you sent back for correction or additional documents.",
    emptyTitle: "No returned applications",
    emptyDescription: "Applications sent back to the client will appear here.",
  },
  forwarded: {
    title: "Forwarded",
    description: "Applications you forwarded for final verification.",
    emptyTitle: "Nothing forwarded",
    emptyDescription: "Applications you have forwarded for final verification will appear here.",
  },
  history: {
    title: "History",
    description: "Applications you have claimed, returned, or forwarded.",
    emptyTitle: "No processed applications",
    emptyDescription: "Your verification history will appear here.",
  },
}

export function VerifierQueuePage({ view }: { view: VerifierView }) {
  const auth = useAuth()
  const copy = queues[view]
  const [searchInput, setSearchInput] = useState("")
  const search = useDebounced(searchInput.trim())
  const [pageState, setPageState] = useState({ key: "", page: 1 })
  const filterKey = `${view}|${search}`
  if (pageState.key !== filterKey) setPageState({ key: filterKey, page: 1 })
  const page = pageState.key === filterKey ? pageState.page : 1
  const params = new URLSearchParams({ view, page: String(page), pageSize: String(pageSize) })
  if (search) params.set("search", search)

  const applications = useQuery({
    queryKey: ["verifier-applications", view, search, page],
    enabled: Boolean(auth.accessToken),
    queryFn: () => apiRequest<VerifierList>(`/api/v1/verifier/applications?${params.toString()}`, { token: auth.accessToken }),
  })

  const total = applications.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / pageSize))

  return (
    <div>
      <PageHeader title={copy.title} description={copy.description} />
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
                        <Link className="font-medium text-primary underline-offset-4 hover:underline" to={`/verifier/applications/${item.code}`}>
                          {item.reference ?? "Submitted application"}
                        </Link>
                      </td>
                      <td className="px-1 py-3">
                        <Badge tone={item.status === "returned_for_correction" ? "warning" : "info"}>{statusLabels[item.status]}</Badge>
                      </td>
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
