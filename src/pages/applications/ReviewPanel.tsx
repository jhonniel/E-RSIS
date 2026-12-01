import { useQuery } from "@tanstack/react-query"
import { useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage, SelectField, TextArea, TextField } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { useDebounced } from "@/hooks/useDebounced.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { accountName, type AccountList } from "../../../shared/account.ts"
import {
  builtinFields,
  personName,
  type ApplicationDetail,
  type ApplicationField,
  type ApplicationPerson,
  type FieldCheck,
} from "../../../shared/application.ts"

export function ReviewPanel({ application, onChanged }: { application: ApplicationDetail; onChanged: () => Promise<void> }) {
  const auth = useAuth()
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const [comment, setComment] = useState({ body: "", kind: "comment", personCode: "", fieldKey: "" })
  const [instructions, setInstructions] = useState("")
  const [requestDocuments, setRequestDocuments] = useState(false)
  const [returnPerson, setReturnPerson] = useState("")
  const [returnField, setReturnField] = useState("")
  const [forwardNote, setForwardNote] = useState("")
  const [confirmReturn, setConfirmReturn] = useState(false)
  const [confirmForward, setConfirmForward] = useState(false)
  const [verifierSearch, setVerifierSearch] = useState("")
  const [verifierCode, setVerifierCode] = useState("")
  const search = useDebounced(verifierSearch.trim())
  const canAssign = auth.user?.role === "admin" && (application.status === "submitted" || application.status === "under_verification")

  const verifiers = useQuery({
    queryKey: ["verifiers", search],
    enabled: Boolean(canAssign && auth.accessToken),
    queryFn: () => {
      const params = new URLSearchParams({ role: "verifier", status: "active", page: "1", pageSize: "50" })
      if (search) params.set("search", search)
      return apiRequest<AccountList>(`/api/v1/users?${params.toString()}`, { token: auth.accessToken })
    },
  })

  async function run(action: () => Promise<unknown>) {
    setPending(true)
    setError("")
    try {
      await action()
      await onChanged()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The review could not be saved.")
    } finally {
      setPending(false)
    }
  }

  const corrections = application.comments.filter((entry) => entry.kind !== "comment")
  const showNotes = application.comments.length > 0 || application.checks.length > 0 || application.review.canClaim || application.review.canReview || canAssign

  if (!showNotes) return null

  return (
    <section className="grid gap-4 rounded-lg border border-border bg-card p-5 shadow-card">
      <div>
        <h2 className="text-base font-semibold">Verification</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {application.review.assignee ? `Assigned to ${application.review.assignee}.` : "No verifier is assigned yet."}
        </p>
      </div>
      {error ? <FormMessage tone="danger">{error}</FormMessage> : null}
      {application.status === "returned_for_correction" && corrections.length > 0 ? (
        <div className="grid gap-2 rounded-md border border-border bg-muted p-3">
          <p className="text-sm font-medium">Correction requested</p>
          {corrections.map((entry) => (
            <p key={entry.code} className="text-sm leading-relaxed">
              {entry.body}
            </p>
          ))}
        </div>
      ) : null}
      {application.review.canClaim ? (
        <Button disabled={pending} onClick={() => void run(() => apiRequest(`/api/v1/applications/${application.code}/claim`, { method: "POST", token: auth.accessToken }))}>
          {pending ? "Starting review" : "Start review"}
        </Button>
      ) : null}
      {canAssign ? (
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (!verifierCode) {
              setError("Choose an active verifier.")
              return
            }
            void run(() =>
              apiRequest(`/api/v1/applications/${application.code}/assign`, {
                method: "POST",
                token: auth.accessToken,
                body: { verifierCode },
              }),
            )
          }}
        >
          <TextField label="Find a verifier" name="verifierSearch" value={verifierSearch} onChange={(event) => setVerifierSearch(event.target.value)} />
          <SelectField label="Assign verifier" name="verifierCode" value={verifierCode} onChange={(event) => setVerifierCode(event.target.value)}>
            <option value="">Select a verifier</option>
            {(verifiers.data?.items ?? []).map((account) => (
              <option key={account.code} value={account.code}>
                {accountName(account)} · {account.email}
              </option>
            ))}
          </SelectField>
          <Button type="submit" variant="outline" disabled={pending || !verifierCode}>
            Assign
          </Button>
        </form>
      ) : null}
      {application.review.canReview
        ? application.persons.map((person) => (
            <div key={person.code} className="grid gap-2">
              <h3 className="text-sm font-semibold">{personName(person)}</h3>
              {fieldsFor(person, application.fields).map((field) => {
                const check = currentCheck(application.checks, person.code, field.key)
                return (
                  <div key={field.key} className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{field.label}</p>
                      <p className="text-sm break-words text-muted-foreground">{field.value || "Not provided"}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant={check?.result === "verified" ? "primary" : "outline"}
                        disabled={pending}
                        onClick={() => void run(() => mark(application.code, auth.accessToken, person.code, field.key, "verified"))}
                      >
                        Verified
                      </Button>
                      <Button
                        size="sm"
                        variant={check?.result === "correction" ? "primary" : "outline"}
                        disabled={pending}
                        onClick={() => void run(() => mark(application.code, auth.accessToken, person.code, field.key, "correction"))}
                      >
                        Needs correction
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          ))
        : null}
      {application.comments.length > 0 ? (
        <ul className="grid gap-2">
          {application.comments.map((entry) => (
            <li key={entry.code} className="rounded-md border border-border p-3">
              <p className="text-xs font-medium text-muted-foreground">
                {kindLabel(entry.kind)} · {entry.author}
              </p>
              <p className="mt-1 text-sm leading-relaxed">{entry.body}</p>
            </li>
          ))}
        </ul>
      ) : null}
      {application.review.canReview ? (
        <form className="grid gap-3" onSubmit={(event) => void saveComment(event)}>
          <SelectField label="Note type" name="kind" value={comment.kind} onChange={(event) => setComment({ ...comment, kind: event.target.value })}>
            <option value="comment">Comment</option>
            <option value="correction">Correction</option>
            <option value="document_request">Document request</option>
          </SelectField>
          <SelectField label="Individual" name="commentPerson" value={comment.personCode} onChange={(event) => setComment({ ...comment, personCode: event.target.value })}>
            <option value="">Whole application</option>
            {application.persons.map((person) => (
              <option key={person.code} value={person.code}>{personName(person)}</option>
            ))}
          </SelectField>
          <TextField label="Field key" name="fieldKey" value={comment.fieldKey} hint="Optional. Example: last_name" onChange={(event) => setComment({ ...comment, fieldKey: event.target.value })} />
          <TextArea label="Comment" name="comment" value={comment.body} onChange={(event) => setComment({ ...comment, body: event.target.value })} />
          <Button type="submit" variant="outline" disabled={pending || comment.body.trim() === ""}>Add comment</Button>
        </form>
      ) : null}
      {application.review.canReview ? (
        <div className="grid gap-3 border-t border-border pt-4">
          <TextArea label="Return instructions" name="instructions" value={instructions} onChange={(event) => setInstructions(event.target.value)} />
          <SelectField label="Individual to correct" name="returnPerson" value={returnPerson} onChange={(event) => setReturnPerson(event.target.value)}>
            <option value="">Whole application</option>
            {application.persons.map((person) => (
              <option key={person.code} value={person.code}>{personName(person)}</option>
            ))}
          </SelectField>
          <TextField label="Field to correct" name="returnField" value={returnField} hint="Optional when the correction is for one field." onChange={(event) => setReturnField(event.target.value)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={requestDocuments} onChange={(event) => setRequestDocuments(event.target.checked)} />
            Request additional documents
          </label>
          {confirmReturn ? (
            <div className="flex flex-wrap gap-2">
              <Button disabled={pending || instructions.trim() === ""} onClick={() => void sendReturn()}>
                {pending ? "Returning" : "Confirm return"}
              </Button>
              <Button variant="ghost" onClick={() => setConfirmReturn(false)}>Cancel</Button>
            </div>
          ) : (
            <Button variant="outline" disabled={instructions.trim() === ""} onClick={() => setConfirmReturn(true)}>
              {requestDocuments ? "Request documents" : "Return to client"}
            </Button>
          )}
          <TextArea label="Forwarding note" name="forwardNote" hint="Optional. Corrections must be cleared before forwarding." value={forwardNote} onChange={(event) => setForwardNote(event.target.value)} />
          {application.review.blocksForward ? (
            <p className="text-sm text-muted-foreground">Resolve correction marks and correction notes before forwarding.</p>
          ) : null}
          {confirmForward ? (
            <div className="flex flex-wrap gap-2">
              <Button disabled={pending || application.review.blocksForward} onClick={() => void sendForward()}>
                {pending ? "Forwarding" : "Confirm forward"}
              </Button>
              <Button variant="ghost" onClick={() => setConfirmForward(false)}>Cancel</Button>
            </div>
          ) : (
            <Button variant="outline" disabled={application.review.blocksForward} onClick={() => setConfirmForward(true)}>
              Forward to final verifier
            </Button>
          )}
        </div>
      ) : null}
    </section>
  )

  async function saveComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await run(async () => {
      await apiRequest(`/api/v1/applications/${application.code}/comments`, {
        method: "POST",
        token: auth.accessToken,
        body: {
          body: comment.body,
          kind: comment.kind,
          personCode: comment.personCode || null,
          fieldKey: comment.fieldKey,
        },
      })
      setComment({ body: "", kind: "comment", personCode: "", fieldKey: "" })
    })
  }

  async function sendReturn() {
    await run(async () => {
      await apiRequest(`/api/v1/applications/${application.code}/return`, {
        method: "POST",
        token: auth.accessToken,
        body: {
          instructions,
          personCode: returnPerson || null,
          fieldKey: returnField,
          requestDocuments,
        },
      })
      setInstructions("")
      setConfirmReturn(false)
    })
  }

  async function sendForward() {
    await run(async () => {
      await apiRequest(`/api/v1/applications/${application.code}/forward`, {
        method: "POST",
        token: auth.accessToken,
        body: { comment: forwardNote },
      })
      setForwardNote("")
      setConfirmForward(false)
    })
  }
}

function mark(code: string, token: string | null, personCode: string, fieldKey: string, result: "verified" | "correction") {
  return apiRequest(`/api/v1/applications/${code}/checks`, {
    method: "POST",
    token,
    body: { checks: [{ personCode, fieldKey, result }] },
  })
}

function fieldsFor(person: ApplicationPerson, fields: readonly ApplicationField[]) {
  const values: Record<string, string> = {
    first_name: person.firstName,
    middle_name: person.middleName,
    last_name: person.lastName,
    suffix: person.suffix,
    date_of_birth: person.dateOfBirth,
    place_of_birth: person.placeOfBirth,
    sex: person.sex,
    civil_status: person.civilStatus,
    nationality: person.nationality,
    address: person.address,
    contact_number: person.contactNumber,
    email: person.email,
  }
  const builtin = builtinFields.map(([key, label]) => ({ key, label, value: values[key] ?? "" }))
  const extras = fields
    .filter((field) => field.active || person.fieldValues.some((entry) => entry.key === field.key))
    .map((field) => ({
      key: field.key,
      label: field.label,
      value: person.fieldValues.find((entry) => entry.key === field.key)?.value ?? "",
    }))
  return [...builtin, ...extras]
}

function currentCheck(checks: readonly FieldCheck[], personCode: string, fieldKey: string) {
  return checks.find((check) => check.current && check.personCode === personCode && check.fieldKey === fieldKey)
}

function kindLabel(kind: string): string {
  if (kind === "correction") return "Correction"
  if (kind === "document_request") return "Document request"
  return "Comment"
}
