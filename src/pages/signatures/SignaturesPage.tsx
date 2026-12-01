import { useQuery } from "@tanstack/react-query"
import { Link } from "react-router-dom"
import { EmptyState } from "@/components/dashboard/EmptyState.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { Badge } from "@/components/ui/badge.tsx"
import { FormMessage } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import { statusLabels, type FinalList } from "../../../shared/application.ts"
import { validationLabel, type SignatureRecord } from "../../../shared/signature.ts"

export function SignaturesPage() {
  const auth = useAuth()
  const finalVerifier = auth.user?.role === "final_verifier"
  const waiting = useQuery({
    queryKey: ["final-applications", "signature"],
    enabled: Boolean(auth.accessToken) && finalVerifier,
    queryFn: () =>
      apiRequest<FinalList>("/api/v1/final-verifier/applications?view=signature&page=1&pageSize=20", { token: auth.accessToken }),
  })
  const history = useQuery({
    queryKey: ["signature-history"],
    enabled: Boolean(auth.accessToken),
    queryFn: () => apiRequest<SignatureRecord[]>("/api/v1/signatures", { token: auth.accessToken }),
  })
  const base = finalVerifier ? "/final-verifier/applications" : "/admin/applications"

  return (
    <div>
      <PageHeader
        title="Signatures"
        description="Signature history remains permanent. A mathematically valid result is not treated as trust."
      />
      <div className="grid gap-4">
        {finalVerifier ? (
          <section className="rounded-lg border border-border bg-card p-5 shadow-card">
            <h2 className="text-base font-semibold">Waiting for signature</h2>
            <p className="mt-1 text-sm text-muted-foreground">Open an application to generate the official PDF and sign it.</p>
            {waiting.isPending ? <p className="mt-3 text-sm text-muted-foreground">Loading applications</p> : null}
            {waiting.isError ? (
              <FormMessage tone="danger">
                {waiting.error instanceof ApiError ? waiting.error.message : "The signature queue could not be loaded."}
              </FormMessage>
            ) : null}
            {waiting.isSuccess && waiting.data.items.length === 0 ? (
              <EmptyState title="No signing work" description="Applications waiting for a signature will appear here." />
            ) : null}
            {waiting.isSuccess && waiting.data.items.length > 0 ? (
              <ul className="mt-3 divide-y divide-border">
                {waiting.data.items.map((item) => (
                  <li key={item.code} className="py-3">
                    <Link className="font-medium text-primary underline-offset-4 hover:underline" to={`${base}/${item.code}`}>
                      {item.reference ?? "Submitted application"}
                    </Link>
                    <p className="text-sm text-muted-foreground">{statusLabels[item.status]}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}
        <section className="rounded-lg border border-border bg-card p-5 shadow-card">
          <h2 className="text-base font-semibold">Signature history</h2>
          {history.isPending ? <p className="mt-3 text-sm text-muted-foreground">Loading signatures</p> : null}
          {history.isError ? (
            <FormMessage tone="danger">
              {history.error instanceof ApiError ? history.error.message : "Signature history could not be loaded."}
            </FormMessage>
          ) : null}
          {history.isSuccess && history.data.length === 0 ? (
            <EmptyState title="No signatures yet" description="Signature history remains permanent once signing is in use." />
          ) : null}
          {history.isSuccess && history.data.length > 0 ? (
            <ul className="mt-3 grid gap-3">
              {history.data.map((signature) => (
                <li key={signature.code} className="rounded-md border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link className="font-medium text-primary underline-offset-4 hover:underline" to={`${base}/${signature.applicationCode}`}>
                      {signature.reference ?? "Application"}
                    </Link>
                    <Badge tone={signature.validationResult === "INVALID" ? "danger" : "warning"}>
                      {validationLabel(signature.validationResult)}
                    </Badge>
                  </div>
                  <p className="mt-1 text-muted-foreground">{signature.signer}</p>
                  <p className="mt-2">Document SHA-256: {signature.documentSha256}</p>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>
    </div>
  )
}
