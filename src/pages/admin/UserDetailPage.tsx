import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { Link, useParams } from "react-router-dom"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { Badge } from "@/components/ui/badge.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage, SelectField, TextField } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import {
  accountName,
  updateAccountSchema,
  type Account,
  type AccountDetail,
  type UpdateAccountInput,
} from "../../../shared/account.ts"
import { roleIds, roleLabels } from "../../../shared/roles.ts"

function toInput(account: Account): UpdateAccountInput {
  return {
    firstName: account.firstName,
    middleName: account.middleName,
    lastName: account.lastName,
    suffix: account.suffix,
    phone: account.phone,
    email: account.email,
    role: account.role,
    status: account.status,
  }
}

export function UserDetailPage() {
  const auth = useAuth()
  const queryClient = useQueryClient()
  const { code = "" } = useParams()
  const [form, setForm] = useState<UpdateAccountInput | null>(null)
  const loadedCode = useRef("")
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [saving, setSaving] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [confirmStatus, setConfirmStatus] = useState(false)

  const detail = useQuery({
    queryKey: ["account", code],
    enabled: Boolean(auth.accessToken && code),
    queryFn: () => apiRequest<AccountDetail>(`/api/v1/users/${code}`, { token: auth.accessToken }),
  })

  useEffect(() => {
    if (!detail.data || detail.data.account.code !== code || loadedCode.current === code) return
    loadedCode.current = code
    setForm(toInput(detail.data.account))
  }, [code, detail.data])

  const account = detail.data?.account
  const self = account?.code === auth.user?.code

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!form) return
    const parsed = updateAccountSchema.safeParse(form)
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the account details.")
      return
    }

    setSaving(true)
    setError("")
    setNotice("")
    try {
      const saved = await apiRequest<Account>(`/api/v1/users/${code}`, {
        method: "PUT",
        token: auth.accessToken,
        body: parsed.data,
      })
      setForm(toInput(saved))
      setNotice("Account updated.")
      await queryClient.invalidateQueries({ queryKey: ["account", code] })
      await queryClient.invalidateQueries({ queryKey: ["accounts"] })
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The account could not be saved.")
    } finally {
      setSaving(false)
    }
  }

  async function changeStatus(next: "active" | "inactive") {
    setSaving(true)
    setError("")
    setNotice("")
    try {
      const saved = await apiRequest<Account>(`/api/v1/users/${code}/${next === "active" ? "activate" : "deactivate"}`, {
        method: "POST",
        token: auth.accessToken,
      })
      setForm(toInput(saved))
      setConfirmStatus(false)
      setNotice(next === "active" ? "Account activated." : "Account deactivated.")
      await queryClient.invalidateQueries({ queryKey: ["account", code] })
      await queryClient.invalidateQueries({ queryKey: ["accounts"] })
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The account status could not be changed.")
    } finally {
      setSaving(false)
    }
  }

  async function sendReset() {
    setSaving(true)
    setError("")
    setNotice("")
    try {
      await apiRequest(`/api/v1/users/${code}/reset-password`, { method: "POST", token: auth.accessToken })
      setConfirmReset(false)
      setNotice("Recovery email sent.")
      await queryClient.invalidateQueries({ queryKey: ["account", code] })
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The recovery email could not be sent.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <PageHeader
        title={account ? accountName(account) : "Account"}
        description="Profile, role, status, and the permanent record of account changes."
        accessory={
          <Button asChild variant="outline">
            <Link to="/admin/users">All users</Link>
          </Button>
        }
      />

      {detail.isPending ? <p className="text-sm text-muted-foreground">Loading account</p> : null}
      {detail.isError ? (
        <div className="grid justify-items-start gap-3">
          <FormMessage tone="danger">
            {detail.error instanceof ApiError ? detail.error.message : "This account could not be loaded."}
          </FormMessage>
          <Button variant="outline" onClick={() => void detail.refetch()}>
            Try again
          </Button>
        </div>
      ) : null}

      {account && detail.data && form ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(18rem,0.8fr)]">
          <form className="grid gap-4 rounded-lg border border-border bg-card p-5 shadow-card" onSubmit={(event) => void onSave(event)}>
            <div className="flex items-center gap-2">
              <Badge tone={account.status === "active" ? "success" : "neutral"}>
                {account.status === "active" ? "Active" : "Inactive"}
              </Badge>
              {account.mustChangePassword ? <Badge tone="warning">Temporary password</Badge> : null}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="First name" name="firstName" value={form.firstName} onChange={(event) => setForm({ ...form, firstName: event.target.value })} required />
              <TextField label="Middle name" name="middleName" value={form.middleName} onChange={(event) => setForm({ ...form, middleName: event.target.value })} />
              <TextField label="Last name" name="lastName" value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} required />
              <TextField label="Suffix" name="suffix" value={form.suffix} onChange={(event) => setForm({ ...form, suffix: event.target.value })} />
              <TextField label="Email" name="email" type="email" autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required />
              <TextField label="Phone" name="phone" type="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
              <SelectField label="Role" name="role" value={form.role} disabled={self} onChange={(event) => setForm({ ...form, role: event.target.value as UpdateAccountInput["role"] })}>
                {roleIds.map((roleId) => (
                  <option key={roleId} value={roleId}>
                    {roleLabels[roleId]}
                  </option>
                ))}
              </SelectField>
              <SelectField label="Status" name="status" value={form.status} disabled={self} onChange={(event) => setForm({ ...form, status: event.target.value as UpdateAccountInput["status"] })}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </SelectField>
            </div>
            {self ? <p className="text-sm text-muted-foreground">You cannot remove your own admin access.</p> : null}
            {error ? <FormMessage tone="danger">{error}</FormMessage> : null}
            {notice ? <FormMessage tone="success">{notice}</FormMessage> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={saving}>
                {saving ? "Saving" : "Save changes"}
              </Button>
            </div>
          </form>

          <div className="grid content-start gap-6">
            <section className="grid gap-3 rounded-lg border border-border bg-card p-5 shadow-card">
              <h2 className="text-base font-semibold">Access</h2>
              {self ? (
                <p className="text-sm text-muted-foreground">Use Password in the header to change your own password.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {confirmReset ? (
                    <>
                      <Button size="sm" disabled={saving} onClick={() => void sendReset()}>
                        {saving ? "Sending" : "Send recovery email"}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmReset(false)}>
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setConfirmReset(true)}>
                      Send password reset
                    </Button>
                  )}
                  {account.status === "active" ? (
                    confirmStatus ? (
                      <>
                        <Button size="sm" variant="outline" disabled={saving} onClick={() => void changeStatus("inactive")}>
                          Confirm deactivation
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirmStatus(false)}>
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => setConfirmStatus(true)}>
                        Deactivate
                      </Button>
                    )
                  ) : (
                    <Button size="sm" variant="outline" disabled={saving} onClick={() => void changeStatus("active")}>
                      Activate
                    </Button>
                  )}
                </div>
              )}
            </section>

            <section className="rounded-lg border border-border bg-card p-5 shadow-card">
              <h2 className="text-base font-semibold">Activity</h2>
              {detail.data.activity.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">No activity recorded.</p>
              ) : (
                <ol className="mt-3 grid gap-3">
                  {detail.data.activity.map((entry, index) => (
                    <li key={`${entry.action}-${entry.at}-${index}`} className="border-b border-border pb-3 last:border-0">
                      <p className="text-sm font-medium">{entry.summary}</p>
                      <p className="text-xs text-muted-foreground">
                        {entry.actor} · {formatWhen(entry.at)}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function formatWhen(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}
