import { useState, type FormEvent } from "react"
import { Link } from "react-router-dom"
import { PasswordRules } from "@/components/auth/PasswordRules.tsx"
import { Logo } from "@/components/brand/Logo.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage, TextField } from "@/components/ui/field.tsx"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { useDocumentTitle } from "@/hooks/useDocumentTitle.ts"
import { recoveryPasswordSchema } from "../../shared/account.ts"

function readRecoveryToken(): string | null {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ""))
  const token = params.get("access_token")
  if (params.get("type") !== "recovery" || !token) return null
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`)
  return token
}

export function ResetPasswordPage() {
  useDocumentTitle("Reset password")
  const [token] = useState(readRecoveryToken)
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [error, setError] = useState("")
  const [done, setDone] = useState(false)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token) return
    const parsed = recoveryPasswordSchema.safeParse({ newPassword, confirmPassword })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the password.")
      return
    }

    setPending(true)
    setError("")
    try {
      await apiRequest("/api/v1/auth/password", {
        method: "POST",
        token,
        body: { mode: "recovery", ...parsed.data },
      })
      setDone(true)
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
        <h1 className="text-3xl font-semibold tracking-tight">Reset password</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {token
            ? "Choose a new password. The recovery link is used once and is not stored in this browser."
            : "Open the recovery link from your email to choose a new password."}
        </p>
      </div>
      {done ? (
        <div className="grid gap-4">
          <FormMessage tone="success">Password updated. Sign in with the new password.</FormMessage>
          <Button asChild>
            <Link to="/login">Sign in</Link>
          </Button>
        </div>
      ) : token ? (
        <form className="grid gap-4" onSubmit={(event) => void onSubmit(event)}>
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
          <Button type="submit" disabled={pending}>
            {pending ? "Saving password" : "Save password"}
          </Button>
        </form>
      ) : (
        <Button asChild variant="outline">
          <Link to="/login">Back to sign in</Link>
        </Button>
      )}
    </main>
  )
}
