import { Link } from "react-router-dom"
import { Button } from "@/components/ui/button.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { useDocumentTitle } from "@/hooks/useDocumentTitle.ts"
import { homeForRole } from "../../shared/roles.ts"

export function ForbiddenPage() {
  useDocumentTitle("Workspace unavailable")
  const auth = useAuth()
  const home = auth.user ? homeForRole(auth.user.role) : "/login"

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6">
      <p className="text-sm font-medium text-muted-foreground">Restricted</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">This workspace is not available</h1>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        Your role does not include this part of E-RSIS.
      </p>
      <div className="mt-6">
        <Button asChild>
          <Link to={home}>Back to your workspace</Link>
        </Button>
      </div>
    </main>
  )
}
