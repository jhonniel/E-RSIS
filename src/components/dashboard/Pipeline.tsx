import type { PipelineStage } from "@/domain/metrics.ts"

export function Pipeline({ stages }: { stages: readonly PipelineStage[] }) {
  return (
    <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
      {stages.map((stage, index) => (
        <li key={stage.id} className="rounded-md bg-muted px-3 py-3">
          <p className="text-xs font-medium text-muted-foreground">{String(index + 1).padStart(2, "0")}</p>
          <p className="mt-2 text-sm font-medium">{stage.label}</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums">{stage.value}</p>
        </li>
      ))}
    </ol>
  )
}
