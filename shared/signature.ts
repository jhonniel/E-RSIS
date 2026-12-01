import { z } from "zod"

export const signedBucket = "signed-documents"
export const validationResults = ["VALID", "INVALID", "EXPIRED", "UNTRUSTED", "REVOKED", "VALIDATION_PENDING"] as const
export type ValidationResult = (typeof validationResults)[number]
export type IntegrityResult = "VALID" | "INVALID"
export type TrustResult = "UNTRUSTED" | "EXPIRED" | "INVALID"

export type CertificatePreview = {
  fingerprint: string
  serialNumber: string
  commonName: string
  organization: string
  issuer: string
  validFrom: string
  validUntil: string
  publicKeyAlgorithm: string
  signatureAlgorithm: string
  keyUsage: string[]
  extendedKeyUsage: string[]
  privateKeyPresent: boolean
  canSign: boolean
  withinValidity: boolean
}

export type CertificateRecord = {
  code: string
  fingerprint: string
  serialNumber: string
  commonName: string
  organization: string
  issuer: string
  validFrom: string
  validUntil: string
  publicKeyAlgorithm: string
  signatureAlgorithm: string
  keyUsage: string[]
  extendedKeyUsage: string[]
  status: "active" | "revoked" | "expired"
  authorized: boolean
  ownerEmail: string
  createdAt: string
}

export type SignatureRecord = {
  code: string
  applicationCode: string
  reference: string | null
  signatureType: string
  validationResult: ValidationResult
  integrity: IntegrityResult
  trust: TrustResult
  signedAt: string
  transactionId: string
  certificateFingerprint: string
  certificateSerial: string
  signer: string
  documentSha256: string
  documentCode: string
}

export type SignatureCheck = {
  integrity: IntegrityResult
  trust: TrustResult
  validationResult: "UNTRUSTED" | "EXPIRED" | "INVALID"
  documentSha256: string
  certificateFingerprint: string
  certificateSerial: string
  signerName: string
  signedAt: string | null
  note: string
}

export type SigningContext = {
  organizationName: string
  reference: string | null
  approvedAt: string | null
  approver: string | null
  certificate: CertificateRecord
}

const certificateFileFields = {
  fileName: z
    .string()
    .trim()
    .regex(/\.(p12|pfx)$/i, "Choose a .p12 or .pfx file.")
    .max(180, "Choose a .p12 or .pfx file."),
  p12Base64: z.string().trim().min(1, "Choose a .p12 or .pfx file.").max(1_400_000, "The certificate file is too large."),
  password: z.string().min(1, "Enter the certificate password.").max(200, "Enter the certificate password."),
}

export const certificateFileSchema = z.object(certificateFileFields)

export const certificateRegisterSchema = certificateFileSchema.extend({
  confirmAuthorized: z.boolean().refine((value) => value, "Confirm that you are authorized to use this certificate."),
})

export const signDocumentSchema = certificateFileSchema.extend({
  certificateCode: z.uuid("Choose a registered certificate."),
  confirmSign: z.boolean().refine((value) => value, "Confirm that you are authorized to sign this document."),
})

export function validationLabel(result: string): string {
  if (result === "UNTRUSTED") return "Mathematically valid, untrusted"
  if (result === "EXPIRED") return "Expired certificate"
  if (result === "INVALID") return "Invalid signature"
  if (result === "REVOKED") return "Revocation was not checked"
  if (result === "VALIDATION_PENDING") return "Validation pending"
  if (result === "VALID") return "Trusted signature"
  return result
}

export function validationNote(result: string): string {
  if (result === "UNTRUSTED") {
    return "The signature matches the document and the certificate public key. No trust list, OCSP, or CRL is configured, so the certificate is not treated as trusted."
  }
  if (result === "EXPIRED") {
    return "The signature matches the document, and the certificate is outside its validity period. It is not treated as trusted."
  }
  if (result === "INVALID") return "The signature does not match the document or the certificate public key."
  return "This result does not by itself establish that a trust authority has accredited the certificate."
}
