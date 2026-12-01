import { randomUUID } from "node:crypto"
import { personName, type ApplicationDetail, type ApplicationPerson } from "../../shared/application.ts"
import {
  certificateFileSchema,
  certificateRegisterSchema,
  signDocumentSchema,
  signedBucket,
  validationResults,
  type CertificatePreview,
  type CertificateRecord,
  type SignatureRecord,
  type SigningContext,
  type ValidationResult,
} from "../../shared/signature.ts"
import { createRateLimiter } from "../auth/rate-limit.ts"
import { HttpError, raiseToHttp } from "../http/errors.ts"
import { CertificateError, decodeCertificate, inspectP12, sameFingerprint } from "../signing/certificate.ts"
import { buildOfficialPdf } from "../signing/pdf.ts"
import { signPreparedPdf, verifySignedPdf } from "../signing/pades.ts"
import { createAdminClient } from "../supabase/clients.ts"
import { loadAccount } from "./accounts.ts"
import { getApplication } from "./applications.ts"
import { listApplicationSerials } from "./serials.ts"

const certificateLimiter = createRateLimiter(8, 10 * 60 * 1000)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function text(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function texts(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []
}

function isValidation(value: string): value is ValidationResult {
  return validationResults.some((item) => item === value)
}

async function call(result: { data: unknown; error: { message: string } | null }): Promise<unknown> {
  if (result.error) throw raiseToHttp(result.error)
  return result.data
}

async function actor(token: string) {
  const context = await loadAccount(token)
  if (context.account.mustChangePassword) {
    throw new HttpError(403, "password_change_required", "Change the temporary password before continuing.")
  }
  return context
}

function limit(context: { account: { code: string } }) {
  if (!certificateLimiter.allow(context.account.code)) {
    throw new HttpError(429, "rate_limited", "Too many certificate attempts. Wait a few minutes and try again.")
  }
}

function previewCertificate(fileName: string, encoded: string, password: string): CertificatePreview {
  if (!/\.(p12|pfx)$/i.test(fileName)) throw new CertificateError("Choose a .p12 or .pfx file.")
  const bytes = decodeCertificate(encoded)
  try {
    return inspectP12(bytes, password)
  } finally {
    bytes.fill(0)
  }
}

function openCertificate(fileName: string, encoded: string, password: string): { bytes: Buffer; preview: CertificatePreview } {
  if (!/\.(p12|pfx)$/i.test(fileName)) throw new CertificateError("Choose a .p12 or .pfx file.")
  const bytes = decodeCertificate(encoded)
  try {
    return { bytes, preview: inspectP12(bytes, password) }
  } catch (error) {
    bytes.fill(0)
    throw error
  }
}

function usable(preview: CertificatePreview) {
  if (!preview.privateKeyPresent) throw new HttpError(400, "invalid_certificate", "The file does not contain a private key.")
  if (!preview.canSign) throw new HttpError(400, "invalid_certificate", "This certificate is not marked for digital signing.")
  if (!preview.withinValidity) {
    throw new HttpError(400, "invalid_certificate", "This certificate is outside its validity period.")
  }
}

function parseCertificate(value: unknown): CertificateRecord {
  if (!isRecord(value) || !/^[0-9a-f-]{36}$/i.test(text(value.code))) {
    throw new HttpError(500, "invalid_certificate", "The certificate record could not be read.")
  }
  const status = text(value.status)
  if (status !== "active" && status !== "revoked" && status !== "expired") {
    throw new HttpError(500, "invalid_certificate", "The certificate record could not be read.")
  }
  return {
    code: text(value.code),
    fingerprint: text(value.fingerprint),
    serialNumber: text(value.serialNumber),
    commonName: text(value.commonName),
    organization: text(value.organization),
    issuer: text(value.issuer),
    validFrom: text(value.validFrom),
    validUntil: text(value.validUntil),
    publicKeyAlgorithm: text(value.publicKeyAlgorithm),
    signatureAlgorithm: text(value.signatureAlgorithm),
    keyUsage: texts(value.keyUsage),
    extendedKeyUsage: texts(value.extendedKeyUsage),
    status,
    authorized: value.authorized === true,
    ownerEmail: text(value.ownerEmail),
    createdAt: text(value.createdAt),
  }
}

function parseCertificates(value: unknown): CertificateRecord[] {
  if (!Array.isArray(value)) throw new HttpError(500, "invalid_certificate", "The certificate list could not be read.")
  return value.map(parseCertificate)
}

function parseSignature(value: unknown): SignatureRecord {
  if (!isRecord(value) || !isValidation(text(value.validationResult))) {
    throw new HttpError(500, "invalid_signature", "The signature record could not be read.")
  }
  const integrity = text(value.integrity)
  const trust = text(value.trust)
  if ((integrity !== "VALID" && integrity !== "INVALID") || (trust !== "UNTRUSTED" && trust !== "EXPIRED" && trust !== "INVALID")) {
    throw new HttpError(500, "invalid_signature", "The signature record could not be read.")
  }
  return {
    code: text(value.code),
    applicationCode: text(value.applicationCode),
    reference: text(value.reference) || null,
    signatureType: text(value.signatureType),
    validationResult: text(value.validationResult) as ValidationResult,
    integrity,
    trust,
    signedAt: text(value.signedAt),
    transactionId: text(value.transactionId),
    certificateFingerprint: text(value.certificateFingerprint),
    certificateSerial: text(value.certificateSerial),
    signer: text(value.signer),
    documentSha256: text(value.documentSha256),
    documentCode: text(value.documentCode),
  }
}

function parseSignatures(value: unknown): SignatureRecord[] {
  if (!Array.isArray(value)) throw new HttpError(500, "invalid_signature", "The signature list could not be read.")
  return value.map(parseSignature)
}

function parseContext(value: unknown): SigningContext {
  if (!isRecord(value)) throw new HttpError(500, "invalid_signature", "The signing request could not be prepared.")
  return {
    organizationName: text(value.organizationName) || "E-RSIS",
    reference: text(value.reference) || null,
    approvedAt: text(value.approvedAt) || null,
    approver: text(value.approver) || null,
    certificate: parseCertificate(value.certificate),
  }
}

function pdfBlob(bytes: Buffer): Blob {
  return new Blob([Uint8Array.from(bytes)], { type: "application/pdf" })
}

function day(value: string | null): string {
  if (!value) return "Not recorded"
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? "Not recorded" : date.toISOString().slice(0, 10)
}

function personDetails(person: ApplicationPerson): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = []
  const add = (label: string, value: string) => {
    if (value.trim()) rows.push({ label, value: value.trim() })
  }
  add("Date of birth", person.dateOfBirth)
  add("Place of birth", person.placeOfBirth)
  add("Sex", person.sex)
  add("Civil status", person.civilStatus)
  add("Nationality", person.nationality)
  add("Address", person.address)
  add("Contact number", person.contactNumber)
  add("Email", person.email)
  for (const field of person.fieldValues) add(field.label, field.value)
  return rows
}

export async function validateCertificate(token: string, input: unknown): Promise<CertificatePreview> {
  const context = await actor(token)
  if (context.account.role !== "final_verifier") {
    throw new HttpError(403, "forbidden", "Only a final verifier can open a signing certificate.")
  }
  limit(context)
  const parsed = certificateFileSchema.parse(input)
  try {
    return previewCertificate(parsed.fileName, parsed.p12Base64, parsed.password)
  } catch (error) {
    if (error instanceof CertificateError) throw new HttpError(400, "invalid_certificate", error.message)
    throw new HttpError(400, "invalid_certificate", "The certificate file could not be read.")
  }
}

export async function registerCertificate(token: string, input: unknown, ip: string | null): Promise<CertificateRecord> {
  const context = await actor(token)
  if (context.account.role !== "final_verifier") {
    throw new HttpError(403, "forbidden", "Only a final verifier can register a signing certificate.")
  }
  limit(context)
  const parsed = certificateRegisterSchema.parse(input)
  let preview: CertificatePreview
  try {
    preview = previewCertificate(parsed.fileName, parsed.p12Base64, parsed.password)
  } catch (error) {
    if (error instanceof CertificateError) throw new HttpError(400, "invalid_certificate", error.message)
    throw new HttpError(400, "invalid_certificate", "The certificate file could not be read.")
  }
  usable(preview)
  const data = await call(
    await context.client.rpc("register_certificate", {
      fingerprint_value: preview.fingerprint,
      serial_value: preview.serialNumber,
      common_name_value: preview.commonName,
      organization_value: preview.organization,
      issuer_value: preview.issuer,
      valid_from_value: preview.validFrom,
      valid_until_value: preview.validUntil,
      public_key_algorithm_value: preview.publicKeyAlgorithm,
      signature_algorithm_value: preview.signatureAlgorithm,
      key_usage_value: preview.keyUsage,
      extended_key_usage_value: preview.extendedKeyUsage,
      request_address: ip,
    }),
  )
  return parseCertificate(data)
}

export async function listCertificates(token: string): Promise<CertificateRecord[]> {
  const context = await actor(token)
  if (context.account.role !== "admin" && context.account.role !== "final_verifier") {
    throw new HttpError(403, "forbidden", "You do not have access to certificate records.")
  }
  return parseCertificates(await call(await context.client.rpc("list_certificates")))
}

export async function revokeCertificate(token: string, code: string, ip: string | null): Promise<CertificateRecord> {
  const context = await actor(token)
  if (context.account.role !== "admin") {
    throw new HttpError(403, "forbidden", "Only an administrator can revoke a certificate authorization.")
  }
  return parseCertificate(
    await call(await context.client.rpc("revoke_certificate", { certificate_code: code, request_address: ip })),
  )
}

export async function signApplication(token: string, code: string, input: unknown, ip: string | null): Promise<ApplicationDetail> {
  const context = await actor(token)
  if (context.account.role !== "final_verifier") {
    throw new HttpError(403, "forbidden", "Only a final verifier can sign an application.")
  }
  limit(context)
  const parsed = signDocumentSchema.parse(input)
  const application = await getApplication(token, code)
  if (application.status !== "awaiting_signature") {
    throw new HttpError(409, "not_signable", "This application is not waiting for a signature.")
  }
  const signing = parseContext(
    await call(
      await context.client.rpc("prepare_signature", {
        application_code: code,
        certificate_code: parsed.certificateCode,
      }),
    ),
  )

  let bytes: Buffer | null = null
  const uploaded: string[] = []
  try {
    const opened = openCertificate(parsed.fileName, parsed.p12Base64, parsed.password)
    bytes = opened.bytes
    const preview = opened.preview
    usable(preview)
    if (
      !sameFingerprint(preview.fingerprint, signing.certificate.fingerprint) ||
      preview.serialNumber !== signing.certificate.serialNumber ||
      preview.commonName !== signing.certificate.commonName
    ) {
      throw new HttpError(400, "certificate_mismatch", "This file does not match the selected certificate.")
    }

    const issued = await listApplicationSerials(token, code)
    const serialByPerson = new Map(issued.map((item) => [item.personCode, item.serial]))
    const prepared = await buildOfficialPdf({
      organizationName: signing.organizationName,
      reference: signing.reference ?? application.reference ?? code,
      documentDate: new Date().toISOString().slice(0, 10),
      approvedAt: day(signing.approvedAt),
      approver: signing.approver ?? "Not recorded",
      signerName: preview.commonName || signing.certificate.ownerEmail,
      serialLine: issued.length === 0 ? "Serial number: Pending issuance" : "Serial numbers are listed with each individual.",
      persons: application.persons.map((person) => ({
        sequence: person.sequence,
        name: personName(person),
        details: [
          ...(serialByPerson.get(person.code) ? [{ label: "Serial number", value: serialByPerson.get(person.code) ?? "" }] : []),
          ...personDetails(person),
        ],
      })),
    })
    const signed = await signPreparedPdf({
      pdf: prepared.pdf,
      widgetRect: prepared.widgetRect,
      p12: bytes,
      password: parsed.password,
      signerName: preview.commonName || signing.certificate.ownerEmail,
      contactInfo: signing.certificate.ownerEmail,
      reason: "E-RSIS approval",
      location: signing.organizationName,
      signingTime: new Date(),
    })
    if (signed.check.integrity !== "VALID" || signed.check.validationResult !== "UNTRUSTED") {
      throw new HttpError(400, "invalid_signature", signed.check.note)
    }
    if (!sameFingerprint(signed.check.certificateFingerprint, preview.fingerprint)) {
      throw new HttpError(400, "invalid_signature", "The signature could not be verified.")
    }

    const unsignedCode = randomUUID()
    const signedCode = randomUUID()
    const unsignedPath = `${code}/${unsignedCode}.pdf`
    const signedPath = `${code}/${signedCode}.pdf`
    const admin = createAdminClient()
    const unsignedUpload = await admin.storage.from(signedBucket).upload(unsignedPath, pdfBlob(signed.unsigned), {
      contentType: "application/pdf",
      upsert: false,
    })
    if (unsignedUpload.error) throw new HttpError(503, "storage_unavailable", "Signed document storage is not available.")
    uploaded.push(unsignedPath)
    const signedUpload = await admin.storage.from(signedBucket).upload(signedPath, pdfBlob(signed.signed), {
      contentType: "application/pdf",
      upsert: false,
    })
    if (signedUpload.error) throw new HttpError(503, "storage_unavailable", "Signed document storage is not available.")
    uploaded.push(signedPath)

    await call(
      await admin.rpc("record_signed_document", {
        actor_id: context.authUserId,
        application_code: code,
        certificate_code: signing.certificate.code,
        unsigned_code: unsignedCode,
        signed_code: signedCode,
        signature_code: randomUUID(),
        signature_transaction: randomUUID(),
        unsigned_storage_path: unsignedPath,
        signed_storage_path: signedPath,
        unsigned_digest: signed.unsignedSha256,
        signed_digest: signed.sha256,
        live_fingerprint: preview.fingerprint,
        live_serial: preview.serialNumber,
        live_common_name: preview.commonName,
        request_address: ip,
      }),
    )
    uploaded.length = 0
  } catch (error) {
    if (uploaded.length > 0) await createAdminClient().storage.from(signedBucket).remove(uploaded)
    if (error instanceof CertificateError) throw new HttpError(400, "invalid_certificate", error.message)
    throw error
  } finally {
    bytes?.fill(0)
  }

  return getApplication(token, code)
}

export async function listApplicationSignatures(token: string, code: string): Promise<SignatureRecord[]> {
  const context = await actor(token)
  return parseSignatures(await call(await context.client.rpc("list_application_signatures", { application_code: code })))
}

export async function listSignatureHistory(token: string): Promise<SignatureRecord[]> {
  const context = await actor(token)
  if (context.account.role !== "admin" && context.account.role !== "final_verifier") {
    throw new HttpError(403, "forbidden", "You do not have access to signature history.")
  }
  return parseSignatures(await call(await context.client.rpc("list_signature_history")))
}

export async function verifyStoredSignature(token: string, code: string, ip: string | null) {
  const context = await actor(token)
  const storagePath = await call(await context.client.rpc("signature_storage_path", { signature_code: code }))
  if (typeof storagePath !== "string") throw new HttpError(404, "not_found", "Signature not found.")
  const admin = createAdminClient()
  const downloaded = await admin.storage.from(signedBucket).download(storagePath)
  if (downloaded.error || !downloaded.data) throw new HttpError(503, "storage_unavailable", "Signed document storage is not available.")
  const check = verifySignedPdf(Buffer.from(await downloaded.data.arrayBuffer()))
  await call(
    await context.client.rpc("note_signature_verification", {
      signature_code: code,
      verification_result: check.validationResult,
      request_address: ip,
    }),
  )
  return check
}

export async function signedDocumentDownload(token: string, applicationCode: string, documentCode: string) {
  const context = await actor(token)
  const storagePath = await call(
    await context.client.rpc("signed_document_path", {
      application_code: applicationCode,
      document_code: documentCode,
    }),
  )
  if (typeof storagePath !== "string") throw new HttpError(404, "not_found", "Document not found.")
  const signed = await createAdminClient().storage.from(signedBucket).createSignedUrl(storagePath, 120, {
    download: "signed-document.pdf",
  })
  if (signed.error || !signed.data) throw new HttpError(503, "storage_unavailable", "Signed document storage is not available.")
  return { url: signed.data.signedUrl, fileName: "signed-document.pdf", expiresIn: 120 }
}
