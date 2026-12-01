import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Link } from "react-router-dom"
import { EmptyState } from "@/components/dashboard/EmptyState.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { Badge } from "@/components/ui/badge.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage, SelectField, TextField } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { useDebounced } from "@/hooks/useDebounced.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { applicationStatuses, statusLabels, type ApplicationList, type ApplicationStatus } from "../../../shared/application.ts"

const pageSize = 20

export function ApplicationListPage({
  basePath,
  canCreate,
}: {
  basePath: "/client/applications" | "/admin/applications"
  canCreate: boolean
}) {
  const auth = useAuth()
  const [searchInput, setSearchInput] = useState("")
  const search = useDebounced(searchInput.trim())
  const [status, setStatus] = useState("")
  const [pageState, setPageState] = useState({ key: "", page: 1 })
  const filterKey = `${search}|${status}`
  if (pageState.key !== filterKey) setPageState({ key: filterKey, page: 1 })
  const page = pageState.key === filterKey ? pageState.page : 1

  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  if (search) params.set("search", search)
  if (status) params.set("status", status)

  const applications = useQuery({
    queryKey: ["applications", basePath, search, status, page],
    enabled: Boolean(auth.accessToken),
    queryFn: () => apiRequest<ApplicationList>(`/api/v1/applications?${params.toString()}`, { token: auth.accessToken }),
  })

  const total = applications.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const filtered = Boolean(search || status)

  return (
    <div>
      <PageHeader
        title="Applications"
        description={canCreate ? "Drafts and submitted applications, with current status." : "Every client application and its current status."}
        accessory={
          canCreate ? (
            <Button asChild>
              <Link to="/client/applications/new">New application</Link>
            </Button>
          ) : undefined
        }
      />
      <section className="rounded-lg border border-border bg-card p-5 shadow-card">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)]">
          <TextField label="Search" name="search" value={searchInput} placeholder="Reference or name" onChange={(event) => setSearchInput(event.target.value)} />
          <SelectField label="Status" name="status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            {applicationStatuses.map((item) => (
              <option key={item} value={item}>
                {statusLabels[item]}
              </option>
            ))}
          </SelectField>
        </div>
        <div className="mt-5">
          {applications.isPending ? <p className="text-sm text-muted-foreground">Loading applications</p> : null}
          {applications.isError ? (
            <div className="grid justify-items-start gap-3">
              <FormMessage tone="danger">
                {applications.error instanceof ApiError ? applications.error.message : "Applications could not be loaded."}
              </FormMessage>
              <Button variant="outline" onClick={() => void applications.refetch()}>
                Try again
              </Button>
            </div>
          ) : null}
          {applications.isSuccess && applications.data.items.length === 0 ? (
            <EmptyState
              title={filtered ? "No matching applications" : "No applications yet"}
              description={filtered ? "No applications match these filters." : "Draft and submitted applications will appear here."}
            />
          ) : null}
          {applications.isSuccess && applications.data.items.length > 0 ? (
            <div className="max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Applications">
              <table className="w-full min-w-[40rem] text-left text-sm">
                <caption className="sr-only">Applications</caption>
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
                        <Link className="font-medium text-primary underline-offset-4 hover:underline" to={`${basePath}/${item.code}`}>
                          {item.reference ?? "Draft"}
                        </Link>
                      </td>
                      <td className="px-1 py-3">
                        <Badge tone={item.status === "draft" ? "warning" : item.status === "completed" ? "success" : "info"}>
                          {statusLabels[item.status as ApplicationStatus]}
                        </Badge>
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
            <p className="text-sm text-muted-foreground">
              Page {page} of {pageCount}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPageState({ key: filterKey, page: page - 1 })}>
                Previous
              </Button>
              <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => setPageState({ key: filterKey, page: page + 1 })}>
                Next
              </Button>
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
