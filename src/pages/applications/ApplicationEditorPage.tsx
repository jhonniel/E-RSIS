import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState, type FormEvent } from "react"
import { Link, useParams } from "react-router-dom"
import { Timeline } from "@/components/dashboard/Timeline.tsx"
import { FinalReviewPanel } from "@/pages/applications/FinalReviewPanel.tsx"
import { SerialIssuePanel } from "@/pages/applications/SerialIssuePanel.tsx"
import { SignaturePanel } from "@/pages/applications/SignaturePanel.tsx"
import { ReviewPanel } from "@/pages/applications/ReviewPanel.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { Badge } from "@/components/ui/badge.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage, SelectField, TextField } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { supabase } from "@/lib/supabase.ts"
import {
  civilStatusOptions,
  personName,
  personSchema,
  sexOptions,
  statusLabels,
  type ApplicationDetail,
  type ApplicationField,
  type PersonInput,
  type UploadTicket,
} from "../../../shared/application.ts"

const emptyPerson: PersonInput = {
  firstName: "",
  middleName: "",
  lastName: "",
  suffix: "",
  dateOfBirth: "",
  placeOfBirth: "",
  sex: "",
  civilStatus: "",
  nationality: "",
  address: "",
  contactNumber: "",
  email: "",
  fieldValues: [],
}

export function ApplicationEditorPage() {
  const auth = useAuth()
  const queryClient = useQueryClient()
  const { code = "" } = useParams()
  const base =
    auth.user?.role === "admin"
      ? "/admin/applications"
      : auth.user?.role === "verifier"
        ? "/verifier/queue"
        : auth.user?.role === "final_verifier"
          ? "/final-verifier/review"
          : "/client/applications"
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [pending, setPending] = useState(false)
  const [confirmSubmit, setConfirmSubmit] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | "new" | null>(null)
  const [person, setPerson] = useState<PersonInput>(emptyPerson)
  const [personCode, setPersonCode] = useState("")
  const [uploadProgress, setUploadProgress] = useState<string>("")

  const detail = useQuery({
    queryKey: ["application", code],
    enabled: Boolean(auth.accessToken && code),
    queryFn: () => apiRequest<ApplicationDetail>(`/api/v1/applications/${code}`, { token: auth.accessToken }),
  })

  const application = detail.data
  const editable = Boolean(application?.editable)

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["application", code] })
    await queryClient.invalidateQueries({ queryKey: ["applications"] })
  }

  function beginEdit(next: PersonInput, nextCode: string | null) {
    setPerson(next)
    setEditing(nextCode ?? "new")
    setError("")
  }

  async function savePerson(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fieldValues = (application?.fields ?? [])
      .filter((field) => field.active)
      .map((field) => ({
        fieldCode: field.code,
        value: person.fieldValues.find((entry) => entry.fieldCode === field.code)?.value ?? "",
      }))
    const parsed = personSchema.safeParse({ ...person, fieldValues })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the individual.")
      return
    }
    setPending(true)
    setError("")
    try {
      const path = editing && editing !== "new" ? `/api/v1/applications/${code}/persons/${editing}` : `/api/v1/applications/${code}/persons`
      await apiRequest(path, {
        method: editing && editing !== "new" ? "PUT" : "POST",
        token: auth.accessToken,
        body: parsed.data,
      })
      setEditing(null)
      setPerson(emptyPerson)
      setNotice("Individual saved.")
      await refresh()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The individual could not be saved.")
    } finally {
      setPending(false)
    }
  }

  async function removeIndividual(target: string) {
    setPending(true)
    setError("")
    try {
      await apiRequest(`/api/v1/applications/${code}/persons/${target}/remove`, { method: "POST", token: auth.accessToken })
      setConfirmRemove(null)
      setNotice("Individual removed.")
      await refresh()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The individual could not be removed.")
    } finally {
      setPending(false)
    }
  }

  async function upload(file: File | undefined) {
    if (!file || !application) return
    setPending(true)
    setError("")
    setUploadProgress("Preparing upload")
    try {
      const ticket = await apiRequest<UploadTicket>(`/api/v1/applications/${code}/documents`, {
        method: "POST",
        token: auth.accessToken,
        body: {
          fileName: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          personCode: personCode || null,
        },
      })
      if (!supabase) throw new ApiError(503, "storage_unavailable", "Document storage is not configured.")
      setUploadProgress("Uploading document")
      const uploaded = await supabase.storage.from(ticket.bucket).uploadToSignedUrl(ticket.path, ticket.token, file, {
        contentType: file.type,
      })
      if (uploaded.error) throw new ApiError(400, "upload_failed", "The document could not be uploaded.")
      setUploadProgress("Checking the file")
      const sha256 = await hashFile(file)
      await apiRequest(`/api/v1/applications/${code}/documents/${ticket.documentCode}/confirm`, {
        method: "POST",
        token: auth.accessToken,
        body: {
          fileName: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          personCode: personCode || null,
          sha256,
        },
      })
      setNotice("Document added.")
      await refresh()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The document could not be uploaded.")
    } finally {
      setPending(false)
      setUploadProgress("")
    }
  }

  async function removeFile(documentCode: string) {
    setPending(true)
    setError("")
    try {
      await apiRequest(`/api/v1/applications/${code}/documents/${documentCode}/remove`, {
        method: "POST",
        token: auth.accessToken,
      })
      setNotice("Document removed.")
      await refresh()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The document could not be removed.")
    } finally {
      setPending(false)
    }
  }

  async function download(documentCode: string) {
    setError("")
    try {
      const ticket = await apiRequest<{ url: string }>(`/api/v1/applications/${code}/documents/${documentCode}/content`, {
        token: auth.accessToken,
      })
      window.open(ticket.url, "_blank", "noopener,noreferrer")
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The document could not be opened.")
    }
  }

  async function submit() {
    setPending(true)
    setError("")
    try {
      await apiRequest(`/api/v1/applications/${code}/submit`, { method: "POST", token: auth.accessToken })
      setConfirmSubmit(false)
      setNotice(application?.status === "returned_for_correction" ? "Application resubmitted." : "Application submitted.")
      await refresh()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The application could not be submitted.")
    } finally {
      setPending(false)
    }
  }

  return (
    <div>
      <PageHeader
        title={application?.reference ?? "Draft application"}
        description="Individuals, supporting documents, and the status history for this application."
        accessory={
          <Button asChild variant="outline">
            <Link to={base}>All applications</Link>
          </Button>
        }
      />
      {detail.isPending ? <p className="text-sm text-muted-foreground">Loading application</p> : null}
      {detail.isError ? (
        <FormMessage tone="danger">
          {detail.error instanceof ApiError ? detail.error.message : "This application could not be loaded."}
        </FormMessage>
      ) : null}
      {error ? (
        <div className="mb-4">
          <FormMessage tone="danger">{error}</FormMessage>
        </div>
      ) : null}
      {notice ? <p className="mb-4 text-sm text-success">{notice}</p> : null}

      {application ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
          <div className="grid gap-6">
            <section className="rounded-lg border border-border bg-card p-5 shadow-card">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={application.status === "draft" ? "warning" : "info"}>{statusLabels[application.status]}</Badge>
                <span className="text-sm text-muted-foreground">{application.persons.length} individuals</span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {editable
                  ? "Save each individual, attach supporting documents, then review the application before submitting it."
                  : "This application has been submitted. Its record stays here while verification continues."}
              </p>
            </section>

            <section className="grid gap-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Individuals</h2>
                {editable ? (
                  <Button variant="outline" size="sm" onClick={() => beginEdit(emptyPerson, null)}>
                    Add individual
                  </Button>
                ) : null}
              </div>
              {application.persons.length === 0 ? (
                <p className="text-sm text-muted-foreground">No individuals yet. Add at least one before submitting.</p>
              ) : (
                <ol className="grid gap-3">
                  {application.persons.map((item, index) => (
                    <li key={item.code} className="rounded-lg border border-border bg-card p-4 shadow-card">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-medium">
                            {index + 1}. {personName(item)}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {[item.dateOfBirth, item.sex, item.civilStatus, item.nationality].filter(Boolean).join(" · ") || "No additional details"}
                          </p>
                        </div>
                        {editable ? (
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                beginEdit(
                                  { ...item, fieldValues: item.fieldValues.map((entry) => ({ fieldCode: entry.fieldCode, value: entry.value })) },
                                  item.code,
                                )
                              }
                            >
                              Edit
                            </Button>
                            {confirmRemove === item.code ? (
                              <Button size="sm" variant="outline" disabled={pending} onClick={() => void removeIndividual(item.code)}>
                                Confirm removal
                              </Button>
                            ) : (
                              <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(item.code)}>
                                Remove
                              </Button>
                            )}
                          </div>
                        ) : null}
                      </div>
                      {item.address ? <p className="mt-2 text-sm">{item.address}</p> : null}
                      {item.fieldValues.length > 0 ? (
                        <dl className="mt-3 grid gap-1 text-sm">
                          {item.fieldValues.map((entry) => (
                            <div key={entry.fieldCode} className="flex gap-2">
                              <dt className="text-muted-foreground">{entry.label}</dt>
                              <dd>{entry.value}</dd>
                            </div>
                          ))}
                        </dl>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}

              {editable && editing ? (
                <form className="grid gap-4 rounded-lg border border-border bg-card p-5 shadow-card" onSubmit={(event) => void savePerson(event)}>
                  <h3 className="font-semibold">{editing === "new" ? "New individual" : "Edit individual"}</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <TextField label="First name" name="firstName" value={person.firstName} onChange={(event) => setPerson({ ...person, firstName: event.target.value })} required />
                    <TextField label="Middle name" name="middleName" value={person.middleName} onChange={(event) => setPerson({ ...person, middleName: event.target.value })} />
                    <TextField label="Last name" name="lastName" value={person.lastName} onChange={(event) => setPerson({ ...person, lastName: event.target.value })} required />
                    <TextField label="Suffix" name="suffix" value={person.suffix} onChange={(event) => setPerson({ ...person, suffix: event.target.value })} />
                    <TextField label="Date of birth" name="dateOfBirth" type="date" value={person.dateOfBirth} onChange={(event) => setPerson({ ...person, dateOfBirth: event.target.value })} />
                    <TextField label="Place of birth" name="placeOfBirth" value={person.placeOfBirth} onChange={(event) => setPerson({ ...person, placeOfBirth: event.target.value })} />
                    <SelectField label="Sex" name="sex" value={person.sex} onChange={(event) => setPerson({ ...person, sex: event.target.value as PersonInput["sex"] })}>
                      <option value="">Not specified</option>
                      {sexOptions.map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </SelectField>
                    <SelectField label="Civil status" name="civilStatus" value={person.civilStatus} onChange={(event) => setPerson({ ...person, civilStatus: event.target.value as PersonInput["civilStatus"] })}>
                      <option value="">Not specified</option>
                      {civilStatusOptions.map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </SelectField>
                    <TextField label="Nationality" name="nationality" value={person.nationality} onChange={(event) => setPerson({ ...person, nationality: event.target.value })} />
                    <TextField label="Contact number" name="contactNumber" value={person.contactNumber} onChange={(event) => setPerson({ ...person, contactNumber: event.target.value })} />
                    <TextField label="Email address" name="email" type="email" value={person.email} onChange={(event) => setPerson({ ...person, email: event.target.value })} />
                    <TextField label="Complete address" name="address" value={person.address} onChange={(event) => setPerson({ ...person, address: event.target.value })} />
                  </div>
                  {application.fields.filter((field) => field.active).map((field) => (
                    <FieldInput
                      key={field.code}
                      field={field}
                      value={person.fieldValues.find((entry) => entry.fieldCode === field.code)?.value ?? ""}
                      onChange={(value) =>
                        setPerson({
                          ...person,
                          fieldValues: [
                            ...person.fieldValues.filter((entry) => entry.fieldCode !== field.code),
                            { fieldCode: field.code, value },
                          ],
                        })
                      }
                    />
                  ))}
                  <div className="flex gap-2">
                    <Button type="submit" disabled={pending}>{pending ? "Saving" : "Save individual"}</Button>
                    <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                  </div>
                </form>
              ) : null}
            </section>

            <section className="rounded-lg border border-border bg-card p-5 shadow-card">
              <h2 className="text-lg font-semibold">Supporting documents</h2>
              {application.documents.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">No documents yet. PDF, PNG, and JPEG files up to 50 MB can be attached.</p>
              ) : (
                <ul className="mt-3 divide-y divide-border">
                  {application.documents.map((document) => (
                    <li key={document.code} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div>
                        <p className="text-sm font-medium">{document.fileName}</p>
                        <p className="text-xs text-muted-foreground">{formatBytes(document.sizeBytes)}</p>
                      </div>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" onClick={() => void download(document.code)}>Download</Button>
                        {editable ? (
                          <Button size="sm" variant="ghost" disabled={pending} onClick={() => void removeFile(document.code)}>Remove</Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {editable ? (
                <div className="mt-4 grid gap-3">
                  <SelectField label="Attach to" name="personCode" value={personCode} onChange={(event) => setPersonCode(event.target.value)}>
                    <option value="">The whole application</option>
                    {application.persons.map((item) => (
                      <option key={item.code} value={item.code}>{personName(item)}</option>
                    ))}
                  </SelectField>
                  <label className="grid gap-1.5 text-sm font-medium">
                    Upload
                    <input
                      className="text-sm font-normal"
                      type="file"
                      accept="application/pdf,image/png,image/jpeg"
                      disabled={pending}
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        event.target.value = ""
                        void upload(file)
                      }}
                    />
                  </label>
                  {uploadProgress ? <p className="text-sm text-muted-foreground">{uploadProgress}</p> : null}
                </div>
              ) : null}
            </section>
          </div>

          <div className="grid content-start gap-6">
            <ReviewPanel application={application} onChanged={refresh} />
            <FinalReviewPanel application={application} onChanged={refresh} />
            <SignaturePanel application={application} onChanged={refresh} />
            <SerialIssuePanel application={application} onChanged={refresh} />
            <section className="rounded-lg border border-border bg-card p-5 shadow-card">
              <h2 className="text-base font-semibold">Tracking</h2>
              <div className="mt-3">
                <Timeline
                  events={application.history.map((entry, index) => ({
                    id: `${entry.at}-${index}`,
                    label: entry.comment || statusLabels[entry.toStatus as keyof typeof statusLabels] || entry.toStatus,
                    detail: entry.actor,
                    at: formatWhen(entry.at),
                  }))}
                />
              </div>
              {application.submittedAt ? (
                <p className="mt-3 text-sm text-muted-foreground">Submitted {formatWhen(application.submittedAt)}</p>
              ) : null}
              <p className="mt-3 text-sm text-muted-foreground">
                Signature records appear in the signature section. Issued serial numbers appear in the serial section.
              </p>
            </section>
            {editable ? (
              <section className="grid gap-3 rounded-lg border border-border bg-card p-5 shadow-card">
                <h2 className="text-base font-semibold">{application.status === "returned_for_correction" ? "Resubmit" : "Submit"}</h2>
                <p className="text-sm text-muted-foreground">
                  After submission, individuals and documents stay locked unless the application is returned for correction.
                </p>
                {confirmSubmit ? (
                  <div className="flex flex-wrap gap-2">
                    <Button disabled={pending || application.persons.length === 0} onClick={() => void submit()}>
                      {pending ? "Submitting" : "Confirm submission"}
                    </Button>
                    <Button variant="ghost" onClick={() => setConfirmSubmit(false)}>Cancel</Button>
                  </div>
                ) : (
                  <Button variant="outline" disabled={application.persons.length === 0} onClick={() => setConfirmSubmit(true)}>
                    Review and submit
                  </Button>
                )}
              </section>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function FieldInput({ field, value, onChange }: { field: ApplicationField; value: string; onChange: (value: string) => void }) {
  if (field.dataType === "select") {
    return (
      <SelectField label={field.label} name={field.key} value={value} required={field.required} onChange={(event) => onChange(event.target.value)}>
        <option value="">Select</option>
        {field.options.map((option) => (
          <option key={option} value={option}>{option}</option>
        ))}
      </SelectField>
    )
  }
  if (field.dataType === "boolean") {
    return (
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={value === "true"} onChange={(event) => onChange(event.target.checked ? "true" : "false")} />
        {field.label}
      </label>
    )
  }
  const type = field.dataType === "date" ? "date" : field.dataType === "number" ? "number" : "text"
  return <TextField label={field.label} name={field.key} type={type} required={field.required} value={value} onChange={(event) => onChange(event.target.value)} />
}

async function hashFile(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer())
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("")
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatWhen(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}
