import { useQuery } from "@tanstack/react-query"
import { Badge } from "@/components/ui/badge.tsx"
import { fetchHealth } from "@/lib/health.ts"
import { supabase } from "@/lib/supabase.ts"

export function SystemStatus() {
  const health = useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => fetchHealth(signal),
  })

  const apiTone = health.isError ? "danger" : health.isSuccess ? "success" : "neutral"
  const apiLabel = health.isError ? "Unavailable" : health.isSuccess ? "Available" : "Checking"

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-card px-4 py-3 shadow-card sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center justify-between gap-3 sm:justify-start">
        <span className="text-sm text-muted-foreground">Platform API</span>
        <Badge tone={apiTone}>{apiLabel}</Badge>
      </div>
      <div className="flex items-center justify-between gap-3 sm:justify-start">
        <span className="text-sm text-muted-foreground">Database</span>
        <Badge tone={supabase ? "success" : "neutral"}>
          {supabase ? "Configuration present" : "Not configured"}
        </Badge>
      </div>
    </div>
  )
}
