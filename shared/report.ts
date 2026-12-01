import { z } from "zod"
import { applicationStatuses, emptyApplicationCounts, type ApplicationCounts, type ApplicationStatus } from "./application.ts"
import { serialStates, type SerialState } from "./serial.ts"
import { validationResults, type ValidationResult } from "./signature.ts"

export const maxReportRows = 5000

const reportDay = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid report date.").or(z.literal(""))

const reportPage = z.object({
  search: z.string().trim().max(80, "Use 80 characters or fewer.").default(""),
  from: reportDay.default(""),
  to: reportDay.default(""),
  page: z.number().int().min(1).max(10_000),
  pageSize: z.number().int().min(1).max(50),
})

function withDateOrder<T extends z.ZodType<{ from: string; to: string }>>(schema: T) {
  return schema.refine((value) => value.from === "" || value.to === "" || value.from <= value.to, {
    message: "Choose a valid report date.",
  })
}

export const applicationReportQuery = withDateOrder(reportPage.safeExtend({
  status: z.union([z.literal(""), z.enum(applicationStatuses)]).default(""),
}))

export const serialReportQuery = withDateOrder(reportPage.safeExtend({
  state: z.union([z.literal(""), z.enum(serialStates)]).default(""),
  source: z.union([z.literal(""), z.enum(["generated", "uploaded"])]).default(""),
}))

export const signatureReportQuery = withDateOrder(reportPage.safeExtend({
  result: z.union([z.literal(""), z.enum(validationResults)]).default(""),
}))

export type ApplicationReportQuery = z.infer<typeof applicationReportQuery>
export type SerialReportQuery = z.infer<typeof serialReportQuery>
export type SignatureReportQuery = z.infer<typeof signatureReportQuery>

export type ReportPage<T> = {
  items: T[]
  page: number
  pageSize: number
  total: number
}

export type ApplicationReportRow = {
  code: string
  reference: string | null
  status: ApplicationStatus
  clientName: string
  personCount: number
  submittedAt: string | null
  updatedAt: string
}

export type SerialReportRow = {
  serial: string
  source: "generated" | "uploaded"
  state: SerialState
  personName: string | null
  applicationCode: string | null
  reference: string | null
  assignedAt: string | null
  createdAt: string
}

export type SignatureReportRow = {
  code: string
  applicationCode: string
  reference: string | null
  signerName: string
  certificateSerial: string
  validationResult: ValidationResult
  integrity: "VALID" | "INVALID"
  trust: "UNTRUSTED" | "EXPIRED" | "INVALID"
  signedAt: string
}

export type ReportActivity = {
  code: string
  summary: string
  at: string
}

export type OperationsReport = {
  applications: ApplicationCounts
  individuals: number
  serials: { available: number; assigned: number; voided: number }
  signatures: { total: number; untrusted: number; invalid: number; expired: number; revoked: number }
  accounts: { total: number; active: number; admin: number; client: number; verifier: number; finalVerifier: number }
  activities: ReportActivity[]
}

const activitySummaries: Record<string, string> = {
  "user.provision": "Account created",
  "user.update": "Account updated",
  "user.password_reset": "Password reset requested",
  "user.password_changed": "Password changed",
  "application.create": "Application created",
  "application.person_save": "Individual saved",
  "application.person_remove": "Individual removed",
  "application.submit": "Application submitted",
  "application.document_add": "Document added",
  "application.document_remove": "Document removed",
  "application.field_save": "Field settings saved",
  "application.verification_start": "Verification started",
  "application.field_check": "Field check saved",
  "application.comment": "Review comment added",
  "application.return": "Application returned",
  "application.forward": "Application forwarded",
  "application.final_review_start": "Final review started",
  "application.final_approve": "Application approved",
  "application.return_to_verifier": "Returned to a verifier",
  "application.return_to_client": "Returned to the client",
  "application.sign": "Document signed",
  "application.issue_serials": "Serial numbers issued",
  "certificate.register": "Certificate registered",
  "certificate.revoke": "Certificate authorization revoked",
  "signature.verify": "Signature checked",
  "serial.settings": "Numbering format saved",
  "serial.generate": "Serial numbers generated",
  "serial.import": "Serial numbers imported",
  "serial.void": "Serial number voided",
}

export function reportActivitySummary(action: string, resourceId: string): string {
  const label = activitySummaries[action] ?? "Activity recorded"
  return resourceId ? `${label} · ${resourceId}` : label
}

export function emptyOperationsReport(): OperationsReport {
  return {
    applications: emptyApplicationCounts(),
    individuals: 0,
    serials: { available: 0, assigned: 0, voided: 0 },
    signatures: { total: 0, untrusted: 0, invalid: 0, expired: 0, revoked: 0 },
    accounts: { total: 0, active: 0, admin: 0, client: 0, verifier: 0, finalVerifier: 0 },
    activities: [],
  }
}
