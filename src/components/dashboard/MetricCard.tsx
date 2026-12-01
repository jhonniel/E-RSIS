import type { LucideIcon } from "lucide-react"
import { Link } from "react-router-dom"
import type { Metric } from "@/domain/metrics.ts"

type MetricCardProps = {
  metric: Metric
  icon: LucideIcon
}

export function MetricCard({ metric, icon: Icon }: MetricCardProps) {
  return (
    <Link
      to={metric.href}
      className="flex flex-col rounded-lg border border-border bg-card p-5 shadow-card hover:border-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="text-sm leading-snug text-muted-foreground">{metric.label}</span>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-secondary text-primary">
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </span>
      <span className="mt-4 text-3xl font-semibold tracking-tight tabular-nums">{metric.value}</span>
    </Link>
  )
}

export function MetricGrid({ items }: { items: readonly MetricCardProps[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {items.map(({ metric, icon }) => (
        <MetricCard key={metric.id} metric={metric} icon={icon} />
      ))}
    </div>
  )
}
