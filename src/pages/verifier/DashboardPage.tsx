import { useQuery } from "@tanstack/react-query"
import { Link } from "react-router-dom"
import { MetricGrid } from "@/components/dashboard/MetricCard.tsx"
import { SectionCard } from "@/components/dashboard/SectionCard.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { SystemStatus } from "@/components/status/SystemStatus.tsx"
import { pairMetrics, verifierMetricIcons } from "@/config/metric-icons.ts"
import { verifierMetricsFromCounts } from "@/domain/metrics.ts"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { emptyVerifierCounts, statusLabels, type VerifierList } from "../../../shared/application.ts"
import { FormMessage } from "@/components/ui/field.tsx"

export function VerifierDashboard() {
  const auth = useAuth()
  const queue = useQuery({
    queryKey: ["verifier-applications", "dashboard"],
    enabled: Boolean(auth.accessToken),
    queryFn: () =>
      apiRequest<VerifierList>("/api/v1/verifier/applications?view=queue&page=1&pageSize=5", { token: auth.accessToken }),
  })
  const counts = queue.data?.counts ?? emptyVerifierCounts()

  return (
    <div>
      <PageHeader title="Verification" description="Applications waiting for review and items already forwarded." />
      <SystemStatus />
      <div className="mt-6 space-y-4">
        {queue.isError ? (
          <FormMessage tone="danger">
            {queue.error instanceof ApiError ? queue.error.message : "The verification queue could not be loaded."}
          </FormMessage>
        ) : null}
        <MetricGrid items={pairMetrics(verifierMetricsFromCounts(counts), verifierMetricIcons)} />
        <SectionCard title="Assigned applications" description="Records currently waiting in your queue.">
          {queue.isPending ? <p className="text-sm text-muted-foreground">Loading applications</p> : null}
          {queue.isSuccess && queue.data.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Queue is clear. Applications waiting for verification will appear here.</p>
          ) : null}
          {queue.isSuccess && queue.data.items.length > 0 ? (
            <ul className="divide-y divide-border">
              {queue.data.items.map((item) => (
                <li key={item.code} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <Link className="font-medium text-primary underline-offset-4 hover:underline" to={`/verifier/applications/${item.code}`}>
                      {item.reference ?? "Submitted application"}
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
      </div>
    </div>
  )
}
