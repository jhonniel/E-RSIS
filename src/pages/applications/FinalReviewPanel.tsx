import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage, SelectField, TextArea, TextField } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { useDebounced } from "@/hooks/useDebounced.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { accountName, type AccountList } from "../../../shared/account.ts"
import type { ApplicationDetail } from "../../../shared/application.ts"

const decisionLabels: Record<string, string> = {
  pending: "In progress",
  verified: "Verified",
  correction: "Returned for correction",
  forward: "Forwarded",
  approve: "Approved",
  return_to_verifier: "Returned to verifier",
  return_to_client: "Returned to client",
}

export function FinalReviewPanel({ application, onChanged }: { application: ApplicationDetail; onChanged: () => Promise<void> }) {
  const auth = useAuth()
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const [note, setNote] = useState("")
  const [verifierInstructions, setVerifierInstructions] = useState("")
  const [clientInstructions, setClientInstructions] = useState("")
  const [requestDocuments, setRequestDocuments] = useState(false)
  const [confirmApprove, setConfirmApprove] = useState(false)
  const [confirmVerifier, setConfirmVerifier] = useState(false)
  const [confirmClient, setConfirmClient] = useState(false)
  const [verifierSearch, setVerifierSearch] = useState("")
  const [verifierCode, setVerifierCode] = useState("")
  const search = useDebounced(verifierSearch.trim())
  const canAssign = auth.user?.role === "admin" && (application.status === "awaiting_final_verification" || application.status === "under_final_review")
  const verifiers = useQuery({
    queryKey: ["final-verifiers", search],
    enabled: Boolean(canAssign && auth.accessToken),
    queryFn: () => {
      const params = new URLSearchParams({ role: "final_verifier", status: "active", page: "1", pageSize: "50" })
      if (search) params.set("search", search)
      return apiRequest<AccountList>(`/api/v1/users?${params.toString()}`, { token: auth.accessToken })
    },
  })

  const visible = application.decisions.length > 0 || application.finalReview.canClaim || application.finalReview.canReview || canAssign
  if (!visible) return null

  async function run(action: () => Promise<unknown>) {
    setPending(true)
    setError("")
    try {
      await action()
      await onChanged()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The decision could not be saved.")
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="grid gap-4 rounded-lg border border-border bg-card p-5 shadow-card">
      <div>
        <h2 className="text-base font-semibold">Final review</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {application.finalReview.assignee
            ? `Final reviewer: ${application.finalReview.assignee}.`
            : "No final verifier is assigned yet."}
        </p>
      </div>
      {error ? <FormMessage tone="danger">{error}</FormMessage> : null}
      {application.decisions.length > 0 ? (
        <ul className="grid gap-2">
          {application.decisions.map((decision, index) => (
            <li key={`${decision.at}-${index}`} className="rounded-md border border-border p-3 text-sm">
              <p className="font-medium">{decision.stage === "final" ? "Final review" : "Verification"} · {decisionLabels[decision.decision] ?? decision.decision}</p>
              <p className="text-muted-foreground">{decision.reviewer}</p>
            </li>
          ))}
        </ul>
      ) : null}
      {application.finalReview.canClaim ? (
        <Button disabled={pending} onClick={() => void run(() => apiRequest(`/api/v1/applications/${application.code}/final-claim`, { method: "POST", token: auth.accessToken }))}>
          {pending ? "Starting review" : "Start final review"}
        </Button>
      ) : null}
      {canAssign ? (
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (!verifierCode) {
              setError("Choose an active final verifier.")
              return
            }
            void run(() =>
              apiRequest(`/api/v1/applications/${application.code}/final-assign`, {
                method: "POST",
                token: auth.accessToken,
                body: { verifierCode },
              }),
            )
          }}
        >
          <TextField label="Find a final verifier" name="finalVerifierSearch" value={verifierSearch} onChange={(event) => setVerifierSearch(event.target.value)} />
          <SelectField label="Assign final verifier" name="finalVerifier" value={verifierCode} onChange={(event) => setVerifierCode(event.target.value)}>
            <option value="">Select a final verifier</option>
            {(verifiers.data?.items ?? []).map((account) => (
              <option key={account.code} value={account.code}>{accountName(account)} · {account.email}</option>
            ))}
          </SelectField>
          <Button type="submit" variant="outline" disabled={pending || !verifierCode}>Assign</Button>
        </form>
      ) : null}
      {application.finalReview.canReview ? (
        <div className="grid gap-4 border-t border-border pt-4">
          <TextArea label="Approval note" name="approvalNote" hint="Optional. Approval sends the application to signature. It does not sign the document." value={note} onChange={(event) => setNote(event.target.value)} />
          {confirmApprove ? (
            <div className="flex flex-wrap gap-2">
              <Button disabled={pending} onClick={() => void run(() => apiRequest(`/api/v1/applications/${application.code}/final-approve`, { method: "POST", token: auth.accessToken, body: { comment: note } }))}>
                {pending ? "Approving" : "Confirm approval"}
              </Button>
              <Button variant="ghost" onClick={() => setConfirmApprove(false)}>Cancel</Button>
            </div>
          ) : (
            <Button variant="outline" onClick={() => setConfirmApprove(true)}>Approve</Button>
          )}
          <TextArea label="Return to verifier" name="verifierInstructions" value={verifierInstructions} onChange={(event) => setVerifierInstructions(event.target.value)} />
          {confirmVerifier ? (
            <div className="flex flex-wrap gap-2">
              <Button disabled={pending || verifierInstructions.trim() === ""} onClick={() => void run(() => apiRequest(`/api/v1/applications/${application.code}/return-to-verifier`, { method: "POST", token: auth.accessToken, body: { instructions: verifierInstructions } }))}>
                Confirm return to verifier
              </Button>
              <Button variant="ghost" onClick={() => setConfirmVerifier(false)}>Cancel</Button>
            </div>
          ) : (
            <Button variant="outline" disabled={verifierInstructions.trim() === ""} onClick={() => setConfirmVerifier(true)}>Return to verifier</Button>
          )}
          <TextArea label="Return to client" name="clientInstructions" value={clientInstructions} onChange={(event) => setClientInstructions(event.target.value)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={requestDocuments} onChange={(event) => setRequestDocuments(event.target.checked)} />
            Request additional documents
          </label>
          {confirmClient ? (
            <div className="flex flex-wrap gap-2">
              <Button disabled={pending || clientInstructions.trim() === ""} onClick={() => void run(() => apiRequest(`/api/v1/applications/${application.code}/return-to-client`, { method: "POST", token: auth.accessToken, body: { instructions: clientInstructions, requestDocuments } }))}>
                Confirm return to client
              </Button>
              <Button variant="ghost" onClick={() => setConfirmClient(false)}>Cancel</Button>
            </div>
          ) : (
            <Button variant="outline" disabled={clientInstructions.trim() === ""} onClick={() => setConfirmClient(true)}>Return to client</Button>
          )}
        </div>
      ) : null}
    </section>
  )
}
