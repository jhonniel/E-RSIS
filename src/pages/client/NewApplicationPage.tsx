import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import type { ApplicationDetail } from "../../../shared/application.ts"

export function NewApplicationPage() {
  const auth = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)

  async function start() {
    setPending(true)
    setError("")
    try {
      const created = await apiRequest<ApplicationDetail>("/api/v1/applications", {
        method: "POST",
        token: auth.accessToken,
      })
      await queryClient.invalidateQueries({ queryKey: ["applications"] })
      navigate(`/client/applications/${created.code}`, { replace: true })
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The draft could not be started.")
    } finally {
      setPending(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="New application"
        description="A new application starts as a draft. Add individuals and supporting documents before submission."
      />
      <section className="grid max-w-xl gap-4 rounded-lg border border-border bg-card p-5 shadow-card">
        <p className="text-sm leading-relaxed text-muted-foreground">
          You can save the draft and return to it. Individuals can be removed until the application is submitted.
        </p>
        {error ? <FormMessage tone="danger">{error}</FormMessage> : null}
        <div>
          <Button disabled={pending} onClick={() => void start()}>
            {pending ? "Starting draft" : "Start draft"}
          </Button>
        </div>
      </section>
    </div>
  )
}
