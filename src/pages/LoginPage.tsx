import { useState, type FormEvent } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { Logo } from "@/components/brand/Logo.tsx"
import { FormMessage, TextField } from "@/components/ui/field.tsx"
import { Button } from "@/components/ui/button.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError } from "@/lib/api.ts"
import { useDocumentTitle } from "@/hooks/useDocumentTitle.ts"
import { homeForRole } from "../../shared/roles.ts"
import { canAccessPath } from "../../shared/roles.ts"

export function LoginPage() {
  useDocumentTitle("Sign in")
  const auth = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError("")
    setPending(true)
    try {
      const user = await auth.signIn(email.trim(), password)
      const from = (location.state as { from?: string } | null)?.from
      const destination =
        user.mustChangePassword
          ? "/account/password"
          : typeof from === "string" && canAccessPath(user.role, from)
            ? from
            : homeForRole(user.role)
      navigate(destination, { replace: true })
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Sign-in could not be completed.")
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="mx-auto grid min-h-screen w-full max-w-md content-center gap-8 px-6 py-12">
      <Logo />
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Sign in</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Accounts are created by an administrator. Public registration is closed.
        </p>
      </div>
      <form className="grid gap-4" onSubmit={(event) => void onSubmit(event)}>
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        {error ? <FormMessage tone="danger">{error}</FormMessage> : null}
        <Button type="submit" disabled={pending}>
          {pending ? "Signing in" : "Sign in"}
        </Button>
      </form>
    </main>
  )
}
