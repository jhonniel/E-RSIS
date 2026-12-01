import { useState, type FormEvent } from "react"
import { Link, useNavigate } from "react-router-dom"
import { PasswordRules } from "@/components/auth/PasswordRules.tsx"
import { Logo } from "@/components/brand/Logo.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage, TextField } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { useDocumentTitle } from "@/hooks/useDocumentTitle.ts"
import { changePasswordSchema, type SessionAccount } from "../../shared/account.ts"
import { homeForRole } from "../../shared/roles.ts"

export function ChangePasswordPage() {
  useDocumentTitle("Change password")
  const auth = useAuth()
  const navigate = useNavigate()
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsed = changePasswordSchema.safeParse({ currentPassword, newPassword, confirmPassword })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the password.")
      return
    }

    setPending(true)
    setError("")
    try {
      const result = await apiRequest<{ user: SessionAccount }>("/api/v1/auth/password", {
        method: "POST",
        token: auth.accessToken,
        body: { mode: "change", ...parsed.data },
      })
      auth.applyUser(result.user)
      navigate(homeForRole(result.user.role), { replace: true })
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The password could not be changed.")
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="mx-auto grid min-h-screen w-full max-w-md content-center gap-8 px-6 py-12">
      <Logo />
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Change your password</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {auth.user?.mustChangePassword
            ? "This account is using a temporary password. Choose a new one before continuing."
            : "Choose a new password for this account."}
        </p>
      </div>
      <form className="grid gap-4" onSubmit={(event) => void onSubmit(event)}>
        <TextField
          label="Current password"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          required
        />
        <TextField
          label="New password"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          required
        />
        <TextField
          label="Confirm new password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          required
        />
        <PasswordRules />
        {error ? <FormMessage tone="danger">{error}</FormMessage> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving password" : "Save password"}
          </Button>
          {auth.user && !auth.user.mustChangePassword ? (
            <Button asChild variant="outline">
              <Link to={homeForRole(auth.user.role)}>Back to workspace</Link>
            </Button>
          ) : null}
        </div>
      </form>
    </main>
  )
}
