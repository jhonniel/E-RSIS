import { useState } from "react"
import { Menu } from "lucide-react"
import { Link, useNavigate } from "react-router-dom"
import { Logo } from "@/components/brand/Logo.tsx"
import { Button } from "@/components/ui/button.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { accountName } from "../../../shared/account.ts"

type HeaderProps = {
  workspace: string
  onMenu: () => void
}

export function Header({ workspace, onMenu }: HeaderProps) {
  const auth = useAuth()
  const navigate = useNavigate()
  const [pending, setPending] = useState(false)
  const name = auth.user ? accountName(auth.user) : ""

  async function signOut() {
    setPending(true)
    try {
      await auth.signOut()
      navigate("/login", { replace: true })
    } finally {
      setPending(false)
    }
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border bg-card/90 px-4 backdrop-blur-sm sm:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation" onClick={onMenu}>
          <Menu className="size-4" />
        </Button>
        <div className="lg:hidden">
          <Logo compact />
        </div>
        <p className="hidden truncate text-sm font-medium text-muted-foreground lg:block">{workspace}</p>
      </div>
      <div className="flex min-w-0 items-center gap-2">
        {name ? <p className="hidden truncate text-sm font-medium sm:block">{name}</p> : null}
        <Button asChild variant="ghost" size="sm">
          <Link to="/account/password">Password</Link>
        </Button>
        <Button variant="outline" size="sm" disabled={pending} onClick={() => void signOut()}>
          {pending ? "Signing out" : "Sign out"}
        </Button>
      </div>
    </header>
  )
}
