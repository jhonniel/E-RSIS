import { History } from "lucide-react"
import { EmptyState } from "@/components/dashboard/EmptyState.tsx"
import type { ActivitySnapshot } from "@/domain/metrics.ts"

export function ActivityList({ items }: { items: readonly ActivitySnapshot[] }) {
  if (items.length === 0) {
    return (
      <EmptyState
        icon={History}
        title="No recent activity"
        description="Submissions, reviews, approvals, signatures, and serial assignments appear here."
      />
    )
  }

  return (
    <ul className="divide-y divide-border">
      {items.map((item) => (
        <li key={item.id} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
          <p className="text-sm">{item.summary}</p>
          <time className="shrink-0 text-xs text-muted-foreground" dateTime={item.at}>
            {item.at}
          </time>
        </li>
      ))}
    </ul>
  )
}
