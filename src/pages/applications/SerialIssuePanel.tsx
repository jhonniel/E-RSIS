import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import type { ApplicationDetail } from "../../../shared/application.ts"
import type { InventoryList, IssuedSerial } from "../../../shared/serial.ts"

export function SerialIssuePanel({ application, onChanged }: { application: ApplicationDetail; onChanged: () => Promise<void> }) {
  const auth = useAuth()
  const queryClient = useQueryClient()
  const canIssue = auth.user?.role === "final_verifier" && application.status === "awaiting_serial_issuance"
  const serials = useQuery({
    queryKey: ["application-serials", application.code],
    enabled: Boolean(auth.accessToken),
    queryFn: () => apiRequest<IssuedSerial[]>(`/api/v1/applications/${application.code}/serial-numbers`, { token: auth.accessToken }),
  })
  const inventory = useQuery({
    queryKey: ["serial-inventory", "available-count"],
    enabled: Boolean(auth.accessToken) && canIssue,
    queryFn: () => apiRequest<InventoryList>("/api/v1/serial-numbers?page=1&pageSize=1", { token: auth.accessToken }),
  })
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const visible = canIssue || serials.isError || (serials.isSuccess && serials.data.length > 0)
  if (!visible) return null

  async function issue() {
    setPending(true)
    setError("")
    try {
      await apiRequest(`/api/v1/applications/${application.code}/issue-serial-numbers`, {
        method: "POST",
        token: auth.accessToken,
        body: {},
      })
      setConfirmed(false)
      await queryClient.invalidateQueries({ queryKey: ["application-serials", application.code] })
      await queryClient.invalidateQueries({ queryKey: ["serial-inventory"] })
      await onChanged()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The serial numbers could not be issued.")
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="rounded-lg border border-border bg-card p-5 shadow-card">
      <h2 className="text-base font-semibold">Serial numbers</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Each individual receives one serial number. Assigned numbers are not reused, and a signed PDF is not changed afterward.
      </p>
      {canIssue ? (
        <p className="mt-3 text-sm">
          Available in inventory: {inventory.data?.counts.available ?? 0}. This application needs {application.persons.length}.
        </p>
      ) : null}
      {serials.isSuccess && serials.data.length > 0 ? (
        <ul className="mt-4 grid gap-2 text-sm">
          {serials.data.map((item) => (
            <li key={item.personCode} className="rounded-md bg-muted px-3 py-2">
              <span className="font-medium">{item.serial}</span>
              <span className="text-muted-foreground"> · {item.personName}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <div className="mt-3"><FormMessage tone="danger">{error}</FormMessage></div> : null}
      {canIssue && serials.data?.length !== application.persons.length ? (
        confirmed ? (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button disabled={pending || application.persons.length === 0} onClick={() => void issue()}>
              {pending ? "Issuing" : "Confirm issuance"}
            </Button>
            <Button variant="ghost" disabled={pending} onClick={() => setConfirmed(false)}>Cancel</Button>
          </div>
        ) : (
          <Button className="mt-4" variant="outline" onClick={() => setConfirmed(true)}>Issue serial numbers</Button>
        )
      ) : null}
    </section>
  )
}
