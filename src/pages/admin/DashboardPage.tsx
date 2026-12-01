import { useQuery } from "@tanstack/react-query"
import { Link } from "react-router-dom"
import { ActivityList } from "@/components/dashboard/ActivityList.tsx"
import { MetricGrid } from "@/components/dashboard/MetricCard.tsx"
import { Pipeline } from "@/components/dashboard/Pipeline.tsx"
import { SectionCard } from "@/components/dashboard/SectionCard.tsx"
import { SerialPanel } from "@/components/dashboard/SerialPanel.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { SystemStatus } from "@/components/status/SystemStatus.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { adminMetricIcons, pairMetrics } from "@/config/metric-icons.ts"
import { adminMetricsFromReport, adminPipelineFromReport } from "@/domain/metrics.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { FormMessage } from "@/components/ui/field.tsx"
import { emptyOperationsReport, type OperationsReport } from "../../../shared/report.ts"

export function AdminDashboard() {
  const auth = useAuth()
  const report = useQuery({
    queryKey: ["operations-report"],
    enabled: Boolean(auth.accessToken),
    queryFn: () => apiRequest<OperationsReport>("/api/v1/reports/dashboard", { token: auth.accessToken }),
  })
  const data = report.data ?? emptyOperationsReport()

  return (
    <div>
      <PageHeader
        title="Operations"
        description="Applications, registry records, serial numbers, and platform activity."
      />
      <SystemStatus />
      <div className="mt-6 space-y-4">
        {report.isError ? (
          <FormMessage tone="danger">
            {report.error instanceof ApiError ? report.error.message : "The operations report could not be loaded."}
          </FormMessage>
        ) : null}
        <MetricGrid items={pairMetrics(adminMetricsFromReport(data), adminMetricIcons)} />
        <SectionCard title="Processing" description="Applications currently counted in each stage.">
          <Pipeline stages={adminPipelineFromReport(data)} />
        </SectionCard>
        <div className="grid gap-4 lg:grid-cols-3">
          <SectionCard className="lg:col-span-2" title="Recent activity" description="The latest recorded actions across the platform.">
            <ActivityList
              items={data.activities.map((item) => ({
                id: item.code,
                summary: item.summary,
                at: formatWhen(item.at),
              }))}
            />
          </SectionCard>
          <SectionCard title="Serial numbers" description="Inventory that is still available, and numbers already issued.">
            <SerialPanel available={data.serials.available} issued={data.serials.assigned} />
            <p className="mt-3 text-sm text-muted-foreground">{data.serials.voided} voided and kept out of circulation.</p>
          </SectionCard>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <SectionCard title="Accounts" description="Active accounts by role.">
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <Count label="Active" value={data.accounts.active} />
              <Count label="Admin" value={data.accounts.admin} />
              <Count label="Client" value={data.accounts.client} />
              <Count label="Verifier" value={data.accounts.verifier} />
              <Count label="Final verifier" value={data.accounts.finalVerifier} />
            </dl>
            <Link className="mt-4 inline-block text-sm font-medium text-primary underline-offset-4 hover:underline" to="/admin/users">
              Open the user registry
            </Link>
          </SectionCard>
          <SectionCard title="Signatures" description="Recorded signature results. A match is untrusted until a trust list is configured.">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <Count label="Recorded" value={data.signatures.total} />
              <Count label="Untrusted" value={data.signatures.untrusted} />
              <Count label="Invalid" value={data.signatures.invalid} />
              <Count label="Expired" value={data.signatures.expired} />
            </dl>
            <Link className="mt-4 inline-block text-sm font-medium text-primary underline-offset-4 hover:underline" to="/admin/reports">
              Open reports
            </Link>
          </SectionCard>
        </div>
      </div>
    </div>
  )
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md bg-muted p-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
    </div>
  )
}

function formatWhen(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(date)
}
