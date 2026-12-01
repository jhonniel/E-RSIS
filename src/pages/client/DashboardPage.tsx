import { useQuery } from "@tanstack/react-query"
import { Link } from "react-router-dom"
import { MetricGrid } from "@/components/dashboard/MetricCard.tsx"
import { SectionCard } from "@/components/dashboard/SectionCard.tsx"
import { Timeline } from "@/components/dashboard/Timeline.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { SystemStatus } from "@/components/status/SystemStatus.tsx"
import { clientMetricIcons, pairMetrics } from "@/config/metric-icons.ts"
import { clientMetricsFromCounts } from "@/domain/metrics.ts"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { emptyApplicationCounts, statusLabels, type ApplicationList } from "../../../shared/application.ts"
import { FormMessage } from "@/components/ui/field.tsx"

export function ClientDashboard() {
  const auth = useAuth()
  const applications = useQuery({
    queryKey: ["applications", "dashboard"],
    enabled: Boolean(auth.accessToken),
    queryFn: () =>
      apiRequest<ApplicationList>("/api/v1/applications?page=1&pageSize=5", { token: auth.accessToken }),
  })
  const counts = applications.data?.counts ?? emptyApplicationCounts()
  const latest = applications.data?.items[0]

  return (
    <div>
      <PageHeader title="Overview" description="Drafts, submissions, reviews, and completed records." />
      <SystemStatus />
      <div className="mt-6 space-y-4">
        {applications.isError ? (
          <FormMessage tone="danger">
            {applications.error instanceof ApiError ? applications.error.message : "Applications could not be loaded."}
          </FormMessage>
        ) : null}
        <MetricGrid items={pairMetrics(clientMetricsFromCounts(counts), clientMetricIcons)} />
        <div className="grid gap-4 lg:grid-cols-3">
          <SectionCard className="lg:col-span-2" title="Applications" description="Your drafts and submitted records.">
            {applications.isPending ? <p className="text-sm text-muted-foreground">Loading applications</p> : null}
            {applications.isSuccess && applications.data.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">No applications yet. Start a draft when you are ready.</p>
            ) : null}
            {applications.isSuccess && applications.data.items.length > 0 ? (
              <ul className="divide-y divide-border">
                {applications.data.items.map((item) => (
                  <li key={item.code} className="flex items-center justify-between gap-3 py-3">
                    <div>
                      <Link className="font-medium text-primary underline-offset-4 hover:underline" to={`/client/applications/${item.code}`}>
                        {item.reference ?? "Draft"}
                      </Link>
                      <p className="text-sm text-muted-foreground">
                        {statusLabels[item.status]} · {item.personCount} {item.personCount === 1 ? "individual" : "individuals"}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
          </SectionCard>
          <SectionCard title="Timeline" description="Progress for your most recently updated application.">
            <Timeline
              events={
                latest?.lastEvent
                  ? [{ id: latest.code, label: latest.lastEvent.label, detail: latest.reference ?? "Draft application", at: formatWhen(latest.lastEvent.at) }]
                  : []
              }
            />
          </SectionCard>
        </div>
      </div>
    </div>
  )
}

function formatWhen(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}
