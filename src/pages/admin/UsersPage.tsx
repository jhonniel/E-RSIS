import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState, type FormEvent } from "react"
import { Link } from "react-router-dom"
import { EmptyState } from "@/components/dashboard/EmptyState.tsx"
import { PasswordRules } from "@/components/auth/PasswordRules.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { Badge } from "@/components/ui/badge.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage, SelectField, TextField } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { useDebounced } from "@/hooks/useDebounced.ts"
import {
  accountName,
  createAccountSchema,
  type Account,
  type AccountList,
} from "../../../shared/account.ts"
import { roleIds, roleLabels } from "../../../shared/roles.ts"

const pageSize = 20

const emptyForm = {
  firstName: "",
  middleName: "",
  lastName: "",
  suffix: "",
  phone: "",
  email: "",
  role: "client" as const,
  password: "",
  confirmPassword: "",
}

export function UsersPage() {
  const auth = useAuth()
  const queryClient = useQueryClient()
  const [searchInput, setSearchInput] = useState("")
  const search = useDebounced(searchInput.trim())
  const [role, setRole] = useState("")
  const [status, setStatus] = useState("")
  const [pageState, setPageState] = useState({ key: "", page: 1 })
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [formError, setFormError] = useState("")
  const [notice, setNotice] = useState("")
  const [saving, setSaving] = useState(false)
  const [confirmCode, setConfirmCode] = useState<string | null>(null)
  const [statusCode, setStatusCode] = useState<string | null>(null)
  const filterKey = `${search}|${role}|${status}`
  if (pageState.key !== filterKey) {
    setPageState({ key: filterKey, page: 1 })
  }
  const page = pageState.key === filterKey ? pageState.page : 1

  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  if (search) params.set("search", search)
  if (role) params.set("role", role)
  if (status) params.set("status", status)

  const accounts = useQuery({
    queryKey: ["accounts", search, role, status, page],
    enabled: Boolean(auth.accessToken),
    queryFn: () => apiRequest<AccountList>(`/api/v1/users?${params.toString()}`, { token: auth.accessToken }),
  })

  const filtered = Boolean(search || role || status)
  const total = accounts.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / pageSize))

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (form.password !== form.confirmPassword) {
      setFormError("The passwords do not match.")
      return
    }
    const parsed = createAccountSchema.safeParse(form)
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Check the account details.")
      return
    }

    setSaving(true)
    setFormError("")
    try {
      await apiRequest<Account>("/api/v1/users", {
        method: "POST",
        token: auth.accessToken,
        body: parsed.data,
      })
      setForm(emptyForm)
      setCreating(false)
      setNotice("Account created. The person signs in with the temporary password and will be asked to change it.")
      await queryClient.invalidateQueries({ queryKey: ["accounts"] })
    } catch (caught) {
      setFormError(caught instanceof ApiError ? caught.message : "The account could not be created.")
    } finally {
      setSaving(false)
    }
  }

  async function deactivate(account: Account) {
    setStatusCode(account.code)
    setNotice("")
    try {
      await apiRequest<Account>(`/api/v1/users/${account.code}/deactivate`, {
        method: "POST",
        token: auth.accessToken,
      })
      setConfirmCode(null)
      setNotice(`${accountName(account)} is inactive.`)
      await queryClient.invalidateQueries({ queryKey: ["accounts"] })
    } catch (caught) {
      setNotice("")
      setFormError(caught instanceof ApiError ? caught.message : "The account could not be deactivated.")
    } finally {
      setStatusCode(null)
    }
  }

  return (
    <div>
      <PageHeader
        title="Users"
        description="Accounts for clients, verifiers, and final verifiers."
        accessory={
          <Button
            variant={creating ? "outline" : "primary"}
            onClick={() => {
              setCreating((current) => !current)
              setFormError("")
            }}
          >
            {creating ? "Close form" : "Create account"}
          </Button>
        }
      />

      {creating ? (
        <form className="mb-6 grid gap-4 rounded-lg border border-border bg-card p-5 shadow-card" onSubmit={(event) => void onCreate(event)}>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="First name" name="firstName" autoComplete="given-name" value={form.firstName} onChange={(event) => setForm({ ...form, firstName: event.target.value })} required />
            <TextField label="Middle name" name="middleName" autoComplete="additional-name" value={form.middleName} onChange={(event) => setForm({ ...form, middleName: event.target.value })} />
            <TextField label="Last name" name="lastName" autoComplete="family-name" value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} required />
            <TextField label="Suffix" name="suffix" value={form.suffix} onChange={(event) => setForm({ ...form, suffix: event.target.value })} />
            <TextField label="Email" name="email" type="email" autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required />
            <TextField label="Phone" name="phone" type="tel" autoComplete="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
            <SelectField label="Role" name="role" value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value as typeof form.role })}>
              {roleIds.map((roleId) => (
                <option key={roleId} value={roleId}>
                  {roleLabels[roleId]}
                </option>
              ))}
            </SelectField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Temporary password" name="password" type="password" autoComplete="new-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required />
            <TextField label="Confirm temporary password" name="confirmPassword" type="password" autoComplete="new-password" value={form.confirmPassword} onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })} required />
          </div>
          <PasswordRules />
          {formError ? <FormMessage tone="danger">{formError}</FormMessage> : null}
          <div>
            <Button type="submit" disabled={saving}>
              {saving ? "Creating account" : "Create account"}
            </Button>
          </div>
        </form>
      ) : null}

      {notice ? <p className="mb-4 text-sm text-success">{notice}</p> : null}
      {!creating && formError ? (
        <div className="mb-4">
          <FormMessage tone="danger">{formError}</FormMessage>
        </div>
      ) : null}

      <section className="rounded-lg border border-border bg-card p-5 shadow-card">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,0.8fr)]">
          <TextField label="Search" name="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Name or email" />
          <SelectField label="Role" name="roleFilter" value={role} onChange={(event) => setRole(event.target.value)}>
            <option value="">All roles</option>
            {roleIds.map((roleId) => (
              <option key={roleId} value={roleId}>
                {roleLabels[roleId]}
              </option>
            ))}
          </SelectField>
          <SelectField label="Status" name="statusFilter" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </SelectField>
        </div>

        <div className="mt-5">
          {accounts.isPending ? <p className="text-sm text-muted-foreground">Loading accounts</p> : null}
          {accounts.isError ? (
            <div className="grid justify-items-start gap-3">
              <FormMessage tone="danger">
                {accounts.error instanceof ApiError ? accounts.error.message : "Accounts could not be loaded."}
              </FormMessage>
              <Button variant="outline" onClick={() => void accounts.refetch()}>
                Try again
              </Button>
            </div>
          ) : null}
          {accounts.isSuccess && accounts.data.items.length === 0 ? (
            <EmptyState
              title={filtered ? "No matching accounts" : "No accounts yet"}
              description={
                filtered
                  ? "No accounts match these filters."
                  : "Client, verifier, and final verifier accounts will appear here after they are created."
              }
            />
          ) : null}
          {accounts.isSuccess && accounts.data.items.length > 0 ? (
            <div className="max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Accounts">
              <table className="w-full min-w-[42rem] text-left text-sm">
                <caption className="sr-only">Accounts</caption>
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th scope="col" className="px-1 py-3 font-medium">Name</th>
                    <th scope="col" className="px-1 py-3 font-medium">Email</th>
                    <th scope="col" className="px-1 py-3 font-medium">Role</th>
                    <th scope="col" className="px-1 py-3 font-medium">Status</th>
                    <th scope="col" className="px-1 py-3 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.data.items.map((account) => {
                    const self = account.code === auth.user?.code
                    return (
                      <tr key={account.code} className="border-b border-border last:border-0">
                        <td className="px-1 py-3">
                          <Link className="font-medium text-primary underline-offset-4 hover:underline" to={`/admin/users/${account.code}`}>
                            {accountName(account)}
                          </Link>
                        </td>
                        <td className="px-1 py-3">{account.email}</td>
                        <td className="px-1 py-3">{roleLabels[account.role]}</td>
                        <td className="px-1 py-3">
                          <Badge tone={account.status === "active" ? "success" : "neutral"}>
                            {account.status === "active" ? "Active" : "Inactive"}
                          </Badge>
                        </td>
                        <td className="px-1 py-3">
                          {self || account.status === "inactive" ? (
                            <span className="text-muted-foreground">{self ? "Signed-in admin" : "Inactive"}</span>
                          ) : confirmCode === account.code ? (
                            <span className="flex flex-wrap gap-2">
                              <Button size="sm" variant="outline" disabled={statusCode === account.code} onClick={() => void deactivate(account)}>
                                {statusCode === account.code ? "Deactivating" : "Confirm deactivation"}
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => setConfirmCode(null)}>
                                Cancel
                              </Button>
                            </span>
                          ) : (
                            <Button size="sm" variant="outline" onClick={() => setConfirmCode(account.code)}>
                              Deactivate
                            </Button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>

        {accounts.isSuccess && total > pageSize ? (
          <div className="mt-4 flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Page {page} of {pageCount}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPageState({ key: filterKey, page: page - 1 })}>
                Previous
              </Button>
              <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => setPageState({ key: filterKey, page: page + 1 })}>
                Next
              </Button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  )
}
