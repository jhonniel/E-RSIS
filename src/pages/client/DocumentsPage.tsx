import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Link } from "react-router-dom"
import { EmptyState } from "@/components/dashboard/EmptyState.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import type { ApplicationDocument } from "../../../shared/application.ts"

export function DocumentsPage() {
  const auth = useAuth()
  const [error, setError] = useState("")
  const documents = useQuery({
    queryKey: ["documents"],
    enabled: Boolean(auth.accessToken),
    queryFn: () => apiRequest<ApplicationDocument[]>("/api/v1/documents", { token: auth.accessToken }),
  })

  async function download(document: ApplicationDocument) {
    if (!document.applicationCode) return
    setError("")
    try {
      const ticket = await apiRequest<{ url: string }>(
        `/api/v1/applications/${document.applicationCode}/documents/${document.code}/content`,
        { token: auth.accessToken },
      )
      window.open(ticket.url, "_blank", "noopener,noreferrer")
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The document could not be opened.")
    }
  }

  return (
    <div>
      <PageHeader title="Documents" description="Supporting documents attached to your applications." />
      {error ? (
        <div className="mb-4">
          <FormMessage tone="danger">{error}</FormMessage>
        </div>
      ) : null}
      <section className="rounded-lg border border-border bg-card p-5 shadow-card">
        {documents.isPending ? <p className="text-sm text-muted-foreground">Loading documents</p> : null}
        {documents.isError ? (
          <FormMessage tone="danger">
            {documents.error instanceof ApiError ? documents.error.message : "Documents could not be loaded."}
          </FormMessage>
        ) : null}
        {documents.isSuccess && documents.data.length === 0 ? (
          <EmptyState title="No documents yet" description="Uploaded supporting documents will appear here." />
        ) : null}
        {documents.isSuccess && documents.data.length > 0 ? (
          <ul className="divide-y divide-border">
            {documents.data.map((document) => (
              <li key={document.code} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-sm font-medium">{document.fileName}</p>
                  <p className="text-xs text-muted-foreground">
                    <Link className="underline-offset-4 hover:underline" to={`/client/applications/${document.applicationCode}`}>
                      {document.applicationReference ?? "Draft"}
                    </Link>
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => void download(document)}>
                  Download
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  )
}
