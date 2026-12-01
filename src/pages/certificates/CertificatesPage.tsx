import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { EmptyState } from "@/components/dashboard/EmptyState.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import { Badge } from "@/components/ui/badge.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import type { CertificatePreview, CertificateRecord } from "../../../shared/signature.ts"

export function CertificatesPage() {
  const auth = useAuth()
  const queryClient = useQueryClient()
  const admin = auth.user?.role === "admin"
  const certificates = useQuery({
    queryKey: ["certificates"],
    enabled: Boolean(auth.accessToken),
    queryFn: () => apiRequest<CertificateRecord[]>("/api/v1/certificates", { token: auth.accessToken }),
  })
  const [file, setFile] = useState<File | null>(null)
  const [password, setPassword] = useState("")
  const [confirmed, setConfirmed] = useState(false)
  const [preview, setPreview] = useState<CertificatePreview | null>(null)
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const [revokeCode, setRevokeCode] = useState("")

  async function encodedFile(): Promise<{ fileName: string; p12Base64: string; password: string }> {
    if (!file) throw new ApiError(400, "invalid_certificate", "Choose a .p12 or .pfx file.")
    return { fileName: file.name, p12Base64: await fileToBase64(file), password }
  }

  async function inspect() {
    setPending(true)
    setError("")
    try {
      const body = await encodedFile()
      setPreview(await apiRequest<CertificatePreview>("/api/v1/certificates/validate", { method: "POST", body, token: auth.accessToken }))
    } catch (caught) {
      setPreview(null)
      setError(caught instanceof ApiError ? caught.message : "The certificate could not be read.")
    } finally {
      setPassword("")
      setPending(false)
    }
  }

  async function register() {
    setPending(true)
    setError("")
    try {
      const body = await encodedFile()
      await apiRequest("/api/v1/certificates/register", {
        method: "POST",
        body: { ...body, confirmAuthorized: confirmed },
        token: auth.accessToken,
      })
      setFile(null)
      setPreview(null)
      setConfirmed(false)
      await queryClient.invalidateQueries({ queryKey: ["certificates"] })
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The certificate could not be registered.")
    } finally {
      setPassword("")
      setPending(false)
    }
  }

  async function revoke(code: string) {
    setPending(true)
    setError("")
    try {
      await apiRequest(`/api/v1/certificates/${code}/revoke`, { method: "POST", body: {}, token: auth.accessToken })
      setRevokeCode("")
      await queryClient.invalidateQueries({ queryKey: ["certificates"] })
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The authorization could not be revoked.")
    } finally {
      setPending(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Certificates"
        description="Certificate metadata and authorization status. Private keys and passwords are never stored or displayed."
      />
      <div className="grid gap-4">
        {error ? <FormMessage tone="danger">{error}</FormMessage> : null}
        {admin ? null : (
          <section className="grid gap-4 rounded-lg border border-border bg-card p-5 shadow-card">
            <div>
              <h2 className="text-base font-semibold">Register a certificate</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                A correct password only opens the file. It does not prove that a trust authority has accredited the certificate. The file and password are discarded after this request.
              </p>
            </div>
            <label className="grid gap-1.5 text-sm font-medium">
              PKCS#12 file
              <input
                className="text-sm font-normal"
                type="file"
                accept=".p12,.pfx,application/x-pkcs12"
                disabled={pending}
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null)
                  setPreview(null)
                }}
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium" htmlFor="certificate-password">
              Certificate password
              <input
                id="certificate-password"
                className="h-11 w-full rounded-md border border-input bg-card px-3 text-sm font-normal"
                type="password"
                autoComplete="off"
                value={password}
                disabled={pending}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={confirmed} disabled={pending} onChange={(event) => setConfirmed(event.target.checked)} />
              I am authorized to use this certificate for E-RSIS signatures.
            </label>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={pending || !file || !password} onClick={() => void inspect()}>
                {pending ? "Checking" : "Check certificate"}
              </Button>
              <Button disabled={pending || !file || !password || !confirmed} onClick={() => void register()}>
                Register certificate
              </Button>
            </div>
            {preview ? <CertificateFacts preview={preview} /> : null}
          </section>
        )}
        <section className="rounded-lg border border-border bg-card p-5 shadow-card">
          {certificates.isPending ? <p className="text-sm text-muted-foreground">Loading certificates</p> : null}
          {certificates.isError ? (
            <FormMessage tone="danger">
              {certificates.error instanceof ApiError ? certificates.error.message : "Certificates could not be loaded."}
            </FormMessage>
          ) : null}
          {certificates.isSuccess && certificates.data.length === 0 ? (
            <EmptyState
              title="No certificates registered"
              description="Registered certificate metadata will appear here."
            />
          ) : null}
          {certificates.isSuccess && certificates.data.length > 0 ? (
            <ul className="grid gap-3">
              {certificates.data.map((certificate) => (
                <li key={certificate.code} className="rounded-md border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{certificate.commonName || "Unnamed certificate"}</p>
                    <Badge tone={certificate.authorized ? "info" : "warning"}>{certificate.authorized ? "Authorized" : certificate.status}</Badge>
                  </div>
                  <p className="mt-1 text-muted-foreground">{certificate.ownerEmail}</p>
                  <p className="mt-2">Issuer: {certificate.issuer || "Not recorded"}</p>
                  <p>Serial: {certificate.serialNumber}</p>
                  <p>Valid: {formatDay(certificate.validFrom)} to {formatDay(certificate.validUntil)}</p>
                  <p>Fingerprint: {certificate.fingerprint}</p>
                  {admin ? (
                    revokeCode === certificate.code ? (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button disabled={pending} onClick={() => void revoke(certificate.code)}>Confirm revoke</Button>
                        <Button variant="ghost" onClick={() => setRevokeCode("")}>Cancel</Button>
                      </div>
                    ) : (
                      <Button className="mt-3" variant="outline" disabled={certificate.status === "revoked"} onClick={() => setRevokeCode(certificate.code)}>
                        Revoke authorization
                      </Button>
                    )
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>
    </div>
  )
}

function CertificateFacts({ preview }: { preview: CertificatePreview }) {
  return (
    <div className="grid gap-1 text-sm">
      <p className="font-medium">{preview.commonName || "Unnamed certificate"}</p>
      <p>Organization: {preview.organization || "Not recorded"}</p>
      <p>Issuer: {preview.issuer || "Not recorded"}</p>
      <p>Serial: {preview.serialNumber}</p>
      <p>Valid: {formatDay(preview.validFrom)} to {formatDay(preview.validUntil)}</p>
      <p>Public key: {preview.publicKeyAlgorithm}</p>
      <p>Signature algorithm: {preview.signatureAlgorithm}</p>
      <p>Key usage: {preview.keyUsage.join(", ") || "Not marked"}</p>
      <p>Extended key usage: {preview.extendedKeyUsage.join(", ") || "None recorded"}</p>
      <p>Private key in file: {preview.privateKeyPresent ? "Yes" : "No"}</p>
      <FormMessage tone="warning">
        Opening this file does not mean the certificate is trusted. No trust list is configured.
      </FormMessage>
    </div>
  )
}

function formatDay(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toISOString().slice(0, 10)
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : ""
      const comma = result.indexOf(",")
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(new Error("The certificate file could not be read."))
    reader.readAsDataURL(file)
  })
}
