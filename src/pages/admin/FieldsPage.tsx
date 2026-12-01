import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState, type FormEvent } from "react"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { Badge } from "@/components/ui/badge.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage, SelectField, TextField } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { fieldSchema, fieldTypes, type ApplicationField, type FieldType } from "../../../shared/application.ts"

const emptyField = {
  key: "",
  label: "",
  dataType: "text" as FieldType,
  required: false,
  position: 0,
  options: "",
}

export function FieldsPage() {
  const auth = useAuth()
  const queryClient = useQueryClient()
  const [form, setForm] = useState(emptyField)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [pending, setPending] = useState(false)

  const fields = useQuery({
    queryKey: ["application-fields"],
    enabled: Boolean(auth.accessToken),
    queryFn: () => apiRequest<ApplicationField[]>("/api/v1/application-fields", { token: auth.accessToken }),
  })

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsed = fieldSchema.safeParse({
      ...form,
      options: form.options.split(",").map((item) => item.trim()).filter(Boolean),
    })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the field.")
      return
    }
    setPending(true)
    setError("")
    try {
      await apiRequest("/api/v1/application-fields", { method: "POST", token: auth.accessToken, body: parsed.data })
      setForm(emptyField)
      setNotice("Field added. It appears on new and draft individual forms.")
      await queryClient.invalidateQueries({ queryKey: ["application-fields"] })
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The field could not be saved.")
    } finally {
      setPending(false)
    }
  }

  async function setActive(field: ApplicationField, active: boolean) {
    setError("")
    try {
      await apiRequest(`/api/v1/application-fields/${field.code}`, {
        method: "PUT",
        token: auth.accessToken,
        body: {
          label: field.label,
          dataType: field.dataType,
          required: field.required,
          position: field.position,
          options: field.options,
          active,
        },
      })
      await queryClient.invalidateQueries({ queryKey: ["application-fields"] })
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The field could not be updated.")
    }
  }

  return (
    <div>
      <PageHeader
        title="Settings"
        description="Additional individual fields. Built-in identity fields stay on every application."
      />
      <form className="mb-6 grid gap-4 rounded-lg border border-border bg-card p-5 shadow-card" onSubmit={(event) => void create(event)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Key" name="key" value={form.key} onChange={(event) => setForm({ ...form, key: event.target.value })} required />
          <TextField label="Label" name="label" value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} required />
          <SelectField label="Type" name="dataType" value={form.dataType} onChange={(event) => setForm({ ...form, dataType: event.target.value as FieldType })}>
            {fieldTypes.map((type) => (
              <option key={type} value={type}>{type}</option>
            ))}
          </SelectField>
          <TextField label="Position" name="position" type="number" value={String(form.position)} onChange={(event) => setForm({ ...form, position: Number(event.target.value) })} />
          <TextField label="Choices" name="options" value={form.options} hint="For a choice field, separate choices with commas." onChange={(event) => setForm({ ...form, options: event.target.value })} />
          <label className="flex items-center gap-2 self-end text-sm font-medium">
            <input type="checkbox" checked={form.required} onChange={(event) => setForm({ ...form, required: event.target.checked })} />
            Required before submission
          </label>
        </div>
        {error ? <FormMessage tone="danger">{error}</FormMessage> : null}
        {notice ? <p className="text-sm text-success">{notice}</p> : null}
        <div>
          <Button type="submit" disabled={pending}>{pending ? "Saving" : "Add field"}</Button>
        </div>
      </form>
      <section className="rounded-lg border border-border bg-card p-5 shadow-card">
        {fields.isPending ? <p className="text-sm text-muted-foreground">Loading fields</p> : null}
        {fields.isSuccess && fields.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">No additional fields yet. The standard individual form is still available.</p>
        ) : null}
        {fields.isSuccess && fields.data.length > 0 ? (
          <ul className="divide-y divide-border">
            {fields.data.map((field) => (
              <li key={field.code} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-sm font-medium">{field.label}</p>
                  <p className="text-xs text-muted-foreground">{field.key} · {field.dataType}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={field.active ? "success" : "neutral"}>{field.active ? "Active" : "Inactive"}</Badge>
                  <Button size="sm" variant="outline" onClick={() => void setActive(field, !field.active)}>
                    {field.active ? "Deactivate" : "Activate"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  )
}
