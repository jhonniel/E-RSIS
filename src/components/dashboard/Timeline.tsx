import { Milestone } from "lucide-react"
import { EmptyState } from "@/components/dashboard/EmptyState.tsx"
import type { TimelineEvent } from "@/domain/metrics.ts"

export function Timeline({ events }: { events: readonly TimelineEvent[] }) {
  if (events.length === 0) {
    return (
      <EmptyState
        icon={Milestone}
        title="No application activity"
        description="The timeline will show submission, verification, corrections, final approval, signature status, and serial issuance."
      />
    )
  }

  return (
    <ol className="space-y-4">
      {events.map((event) => (
        <li key={event.id} className="border-l-2 border-border pl-4">
          <p className="text-sm font-medium">{event.label}</p>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{event.detail}</p>
          <time className="mt-1 block text-xs text-muted-foreground" dateTime={event.at}>
            {event.at}
          </time>
        </li>
      ))}
    </ol>
  )
}
