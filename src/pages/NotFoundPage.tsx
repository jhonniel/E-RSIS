import { Link } from "react-router-dom"
import { Button } from "@/components/ui/button.tsx"
import { useDocumentTitle } from "@/hooks/useDocumentTitle.ts"

export function NotFoundPage() {
  useDocumentTitle("Page not found")

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6">
      <p className="text-sm font-medium text-muted-foreground">404</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">This page is not part of E-RSIS.</h1>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        The address does not match a page in E-RSIS.
      </p>
      <div className="mt-6">
        <Button asChild variant="primary">
          <Link to="/">Back to home</Link>
        </Button>
      </div>
    </main>
  )
}
