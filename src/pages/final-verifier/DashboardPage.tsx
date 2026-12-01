import { useQuery } from "@tanstack/react-query"
import { Link } from "react-router-dom"
import { MetricGrid } from "@/components/dashboard/MetricCard.tsx"
import { SectionCard } from "@/components/dashboard/SectionCard.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { SystemStatus } from "@/components/status/SystemStatus.tsx"
import { finalVerifierMetricIcons, pairMetrics } from "@/config/metric-icons.ts"
import { finalVerifierMetricsFromCounts } from "@/domain/metrics.ts"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { emptyFinalCounts, statusLabels, type FinalList } from "../../../shared/application.ts"
import { FormMessage } from "@/components/ui/field.tsx"

export function FinalVerifierDashboard() {
  const auth = useAuth()
  const queue = useQuery({
    queryKey: ["final-applications", "dashboard"],
    enabled: Boolean(auth.accessToken),
    queryFn: () =>
      apiRequest<FinalList>("/api/v1/final-verifier/applications?view=queue&page=1&pageSize=5", { token: auth.accessToken }),
  })
  const counts = queue.data?.counts ?? emptyFinalCounts()

  return (
    <div>
      <PageHeader title="Final review" description="Approvals, cryptographic signatures, and serial issuance." />
      <SystemStatus />
      <div className="mt-6 space-y-4">
        {queue.isError ? (
          <FormMessage tone="danger">
            {queue.error instanceof ApiError ? queue.error.message : "The final review queue could not be loaded."}
          </FormMessage>
        ) : null}
        <MetricGrid items={pairMetrics(finalVerifierMetricsFromCounts(counts), finalVerifierMetricIcons)} />
        <div className="grid gap-4 xl:grid-cols-2">
          <SectionCard title="Waiting for final review" description="Applications forwarded by a verifier.">
            {queue.isPending ? <p className="text-sm text-muted-foreground">Loading applications</p> : null}
            {queue.isSuccess && queue.data.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing is waiting for final review.</p>
            ) : null}
            {queue.isSuccess && queue.data.items.length > 0 ? (
              <ul className="divide-y divide-border">
                {queue.data.items.map((item) => (
                  <li key={item.code} className="py-3">
                    <Link className="font-medium text-primary underline-offset-4 hover:underline" to={`/final-verifier/applications/${item.code}`}>
                      {item.reference ?? "Submitted application"}
                    </Link>
                    <p className="text-sm text-muted-foreground">
                      {statusLabels[item.status]} · {item.personCount} {item.personCount === 1 ? "individual" : "individuals"}
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
          </SectionCard>
          <SectionCard title="Signature queue" description="Approved applications waiting for a cryptographic signature. Open an application to sign it. The certificate file is not kept.">
            <p className="text-sm text-muted-foreground">
              {counts.signature === 0
                ? "No documents are waiting for signature."
                : `${counts.signature} approved ${counts.signature === 1 ? "application is" : "applications are"} waiting for signature.`}
            </p>
          </SectionCard>
        </div>
      </div>
    </div>
  )
}
