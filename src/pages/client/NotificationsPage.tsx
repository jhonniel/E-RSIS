import { useQuery, useQueryClient } from "@tanstack/react-query"
import { EmptyState } from "@/components/dashboard/EmptyState.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import type { ClientNotification } from "../../../shared/application.ts"

export function NotificationsPage() {
  const auth = useAuth()
  const queryClient = useQueryClient()
  const notifications = useQuery({
    queryKey: ["notifications"],
    enabled: Boolean(auth.accessToken),
    queryFn: () => apiRequest<ClientNotification[]>("/api/v1/notifications", { token: auth.accessToken }),
  })

  async function markRead(code: string) {
    await apiRequest(`/api/v1/notifications/${code}/read`, { method: "POST", token: auth.accessToken })
    await queryClient.invalidateQueries({ queryKey: ["notifications"] })
  }

  return (
    <div>
      <PageHeader title="Notifications" description="Updates about submissions, corrections, and completed records." />
      <section className="rounded-lg border border-border bg-card p-5 shadow-card">
        {notifications.isPending ? <p className="text-sm text-muted-foreground">Loading notifications</p> : null}
        {notifications.isError ? (
          <FormMessage tone="danger">
            {notifications.error instanceof ApiError ? notifications.error.message : "Notifications could not be loaded."}
          </FormMessage>
        ) : null}
        {notifications.isSuccess && notifications.data.length === 0 ? (
          <EmptyState title="No notifications" description="Requests for correction and completion notices will appear here." />
        ) : null}
        {notifications.isSuccess && notifications.data.length > 0 ? (
          <ul className="divide-y divide-border">
            {notifications.data.map((item) => (
              <li key={item.code} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div>
                  <p className="text-sm font-medium">{item.title}</p>
                  <p className="text-sm text-muted-foreground">{item.body}</p>
                </div>
                {item.readAt ? (
                  <span className="text-xs text-muted-foreground">Read</span>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => void markRead(item.code)}>
                    Mark read
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  )
}
