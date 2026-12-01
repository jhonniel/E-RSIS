import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Link } from "react-router-dom"
import { Badge } from "@/components/ui/badge.tsx"
import { Button } from "@/components/ui/button.tsx"
import { FormMessage, SelectField } from "@/components/ui/field.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { ApiError, apiRequest } from "@/lib/api.ts"
import type { ApplicationDetail, DownloadTicket } from "../../../shared/application.ts"
import { validationLabel, validationNote, type CertificateRecord, type SignatureCheck, type SignatureRecord } from "../../../shared/signature.ts"

export function SignaturePanel({ application, onChanged }: { application: ApplicationDetail; onChanged: () => Promise<void> }) {
  const auth = useAuth()
  const queryClient = useQueryClient()
  const canSign = auth.user?.role === "final_verifier" && application.status === "awaiting_signature"
  const signatures = useQuery({
    queryKey: ["application-signatures", application.code],
    enabled: Boolean(auth.accessToken),
    queryFn: () => apiRequest<SignatureRecord[]>(`/api/v1/applications/${application.code}/signatures`, { token: auth.accessToken }),
  })
  const certificates = useQuery({
    queryKey: ["certificates"],
    enabled: Boolean(auth.accessToken) && canSign,
    queryFn: () => apiRequest<CertificateRecord[]>("/api/v1/certificates", { token: auth.accessToken }),
  })
  const [certificateCode, setCertificateCode] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [password, setPassword] = useState("")
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const [check, setCheck] = useState<SignatureCheck | null>(null)
  const authorized = (certificates.data ?? []).filter((certificate) => certificate.authorized)
  const visible = canSign || signatures.isError || (signatures.isSuccess && signatures.data.length > 0)
  if (!visible) return null

  async function sign() {
    if (!file) {
      setError("Choose the .p12 or .pfx file for the selected certificate.")
      return
    }
    setPending(true)
    setError("")
    try {
      await apiRequest(`/api/v1/applications/${application.code}/sign`, {
        method: "POST",
        token: auth.accessToken,
        body: {
          certificateCode,
          fileName: file.name,
          p12Base64: await fileToBase64(file),
          password,
          confirmSign: confirmed,
        },
      })
      setFile(null)
      setConfirmed(false)
      setCheck(null)
      await queryClient.invalidateQueries({ queryKey: ["application-signatures", application.code] })
      await queryClient.invalidateQueries({ queryKey: ["signature-history"] })
      await onChanged()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The document could not be signed.")
    } finally {
      setPassword("")
      setPending(false)
    }
  }

  async function verify(code: string) {
    setPending(true)
    setError("")
    try {
      setCheck(await apiRequest<SignatureCheck>(`/api/v1/signatures/${code}/verify`, { token: auth.accessToken }))
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The signature could not be checked.")
    } finally {
      setPending(false)
    }
  }

  async function download(documentCode: string) {
    setError("")
    try {
      const ticket = await apiRequest<DownloadTicket>(
        `/api/v1/applications/${application.code}/signed-documents/${documentCode}/content`,
        { token: auth.accessToken },
      )
      window.open(ticket.url, "_blank", "noopener")
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The signed document could not be opened.")
    }
  }

  return (
    <section className="grid gap-4 rounded-lg border border-border bg-card p-5 shadow-card">
      <div>
        <h2 className="text-base font-semibold">Signature</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          The official PDF is signed with a certificate you upload again for this request. The file and password are not stored. A matching signature is not treated as trusted.
        </p>
      </div>
      {error ? <FormMessage tone="danger">{error}</FormMessage> : null}
      {canSign ? (
        <div className="grid gap-3">
          {authorized.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Register an authorized certificate before signing.{" "}
              <Link className="text-primary underline-offset-4 hover:underline" to="/final-verifier/certificates">Certificates</Link>
            </p>
          ) : (
            <>
              <SelectField label="Certificate" name="certificateCode" value={certificateCode} onChange={(event) => setCertificateCode(event.target.value)}>
                <option value="">Select a certificate</option>
                {authorized.map((certificate) => (
                  <option key={certificate.code} value={certificate.code}>
                    {certificate.commonName || certificate.ownerEmail} · {certificate.serialNumber}
                  </option>
                ))}
              </SelectField>
              <label className="grid gap-1.5 text-sm font-medium">
                PKCS#12 file
                <input className="text-sm font-normal" type="file" accept=".p12,.pfx,application/x-pkcs12" disabled={pending} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
              </label>
              <label className="grid gap-1.5 text-sm font-medium" htmlFor="signing-password">
                Certificate password
                <input
                  id="signing-password"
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
                I am authorized to sign this approved document.
              </label>
              <Button disabled={pending || !certificateCode || !file || !password || !confirmed} onClick={() => void sign()}>
                {pending ? "Signing" : "Sign official PDF"}
              </Button>
            </>
          )}
        </div>
      ) : null}
      {application.status === "awaiting_serial_issuance" ? (
        <p className="text-sm text-muted-foreground">A signed PDF is not changed after it is signed. Serial numbers issued afterward stay on the application record.</p>
      ) : null}
      {signatures.isPending ? <p className="text-sm text-muted-foreground">Loading signatures</p> : null}
      {signatures.isSuccess && signatures.data.length > 0 ? (
        <ul className="grid gap-3">
          {signatures.data.map((signature) => (
            <li key={signature.code} className="rounded-md border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">{signature.signer}</p>
                <Badge tone={signature.validationResult === "INVALID" ? "danger" : "warning"}>{validationLabel(signature.validationResult)}</Badge>
              </div>
              <p className="mt-2 text-muted-foreground">{validationNote(signature.validationResult)}</p>
              <p className="mt-2">Certificate serial: {signature.certificateSerial}</p>
              <p>Fingerprint: {signature.certificateFingerprint}</p>
              <p>Document SHA-256: {signature.documentSha256}</p>
              <p>Transaction: {signature.transactionId}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="outline" disabled={pending} onClick={() => void download(signature.documentCode)}>Download signed PDF</Button>
                <Button variant="ghost" disabled={pending} onClick={() => void verify(signature.code)}>Check again</Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {check ? (
        <FormMessage tone="warning">
          {validationLabel(check.validationResult)}. {check.note}
        </FormMessage>
      ) : null}
    </section>
  )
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
