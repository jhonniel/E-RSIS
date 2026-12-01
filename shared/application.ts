import { z } from "zod"

export const applicationStatuses = [
  "draft",
  "submitted",
  "under_verification",
  "returned_for_correction",
  "awaiting_final_verification",
  "under_final_review",
  "approved",
  "awaiting_signature",
  "signature_completed",
  "awaiting_serial_issuance",
  "completed",
] as const

export type ApplicationStatus = (typeof applicationStatuses)[number]

export const documentMimeTypes = ["application/pdf", "image/png", "image/jpeg"] as const
export const maxDocumentBytes = 50 * 1024 * 1024
export const maxPersonsPerApplication = 100
export const maxDocumentsPerApplication = 30
export const applicationBucket = "application-documents"

export const sexOptions = ["Female", "Male", "Intersex"] as const
export const civilStatusOptions = ["Single", "Married", "Widowed", "Separated", "Divorced"] as const
export const editableStatuses = ["draft", "returned_for_correction"] as const

export const statusLabels: Record<ApplicationStatus, string> = {
  draft: "Draft",
  submitted: "Submitted",
  under_verification: "Under verification",
  returned_for_correction: "Returned for correction",
  awaiting_final_verification: "Awaiting final verification",
  under_final_review: "Under final review",
  approved: "Approved",
  awaiting_signature: "Awaiting signature",
  signature_completed: "Signature completed",
  awaiting_serial_issuance: "Awaiting serial issuance",
  completed: "Completed",
}

export function isEditableStatus(status: string): boolean {
  return editableStatuses.some((item) => item === status)
}

const optionalText = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer.`)

function todayStamp(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, "0")
  const day = String(now.getDate()).padStart(2, "0")
  return `${now.getFullYear()}-${month}-${day}`
}

export const personSchema = z.object({
  firstName: z.string().trim().min(1, "Enter a first name.").max(80, "Use 80 characters or fewer."),
  middleName: optionalText(80),
  lastName: z.string().trim().min(1, "Enter a last name.").max(80, "Use 80 characters or fewer."),
  suffix: optionalText(40),
  dateOfBirth: z
    .string()
    .trim()
    .refine((value) => value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value), "Enter a valid date of birth.")
    .refine((value) => value === "" || value <= todayStamp(), "Date of birth cannot be in the future."),
  placeOfBirth: optionalText(160),
  sex: z.union([z.literal(""), z.enum(sexOptions)]),
  civilStatus: z.union([z.literal(""), z.enum(civilStatusOptions)]),
  nationality: optionalText(80),
  address: optionalText(300),
  contactNumber: optionalText(30),
  email: z
    .string()
    .trim()
    .max(160, "Use 160 characters or fewer.")
    .refine((value) => value === "" || z.email().safeParse(value).success, "Enter a valid email address."),
  fieldValues: z
    .array(
      z.object({
        fieldCode: z.uuid(),
        value: z.string().max(2000, "Use 2000 characters or fewer."),
      }),
    )
    .max(50),
})

export type PersonInput = z.infer<typeof personSchema>

export const fieldTypes = ["text", "date", "number", "boolean", "select"] as const
export type FieldType = (typeof fieldTypes)[number]

const fieldObject = z.object({
  key: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]{1,40}$/, "Use a lowercase key such as passport_number."),
  label: z.string().trim().min(1, "Enter a label.").max(80, "Use 80 characters or fewer."),
  dataType: z.enum(fieldTypes),
  required: z.boolean(),
  position: z.number().int().min(0).max(1000),
  options: z.array(z.string().trim().min(1).max(80)).max(20),
})

function requireChoices<T extends { dataType: string; options: string[] }>(value: T) {
  return value.dataType !== "select" || value.options.length >= 2
}

export const fieldSchema = fieldObject.refine(requireChoices, {
  path: ["options"],
  message: "Add at least two choices.",
})

export type FieldInput = z.infer<typeof fieldSchema>

export const fieldUpdateSchema = fieldObject.omit({ key: true }).extend({ active: z.boolean() }).refine(requireChoices, {
  path: ["options"],
  message: "Add at least two choices.",
})

export type FieldUpdateInput = z.infer<typeof fieldUpdateSchema>

export const documentPrepareSchema = z.object({
  fileName: z.string().trim().min(1, "Choose a file.").max(180),
  mimeType: z.enum(documentMimeTypes),
  sizeBytes: z.number().int().positive().max(maxDocumentBytes, "Files must be 50 MB or smaller."),
  personCode: z.uuid().nullable(),
})

export const documentConfirmSchema = documentPrepareSchema.extend({
  sha256: z.string().regex(/^[a-f0-9]{64}$/i, "The file hash is invalid."),
})

export type ApplicationCounts = Record<ApplicationStatus, number>

export function emptyApplicationCounts(): ApplicationCounts {
  return Object.fromEntries(applicationStatuses.map((status) => [status, 0])) as ApplicationCounts
}

export type ApplicationSummary = {
  code: string
  reference: string | null
  status: ApplicationStatus
  submittedAt: string | null
  updatedAt: string
  personCount: number
  documentCount: number
  lastEvent: { label: string; at: string } | null
}

export type ApplicationList = {
  items: ApplicationSummary[]
  page: number
  pageSize: number
  total: number
  counts: ApplicationCounts
}

export type ApplicationField = {
  code: string
  key: string
  label: string
  dataType: FieldType
  required: boolean
  position: number
  active: boolean
  options: string[]
}

export type PersonFieldValue = {
  fieldCode: string
  key: string
  label: string
  value: string
}

export type ApplicationPerson = Omit<PersonInput, "fieldValues"> & {
  code: string
  sequence: number
  fieldValues: PersonFieldValue[]
}

export type ApplicationDocument = {
  code: string
  fileName: string
  mimeType: string
  sizeBytes: number
  personCode: string | null
  createdAt: string
  applicationCode?: string
  applicationReference?: string | null
}

export type ApplicationHistory = {
  fromStatus: string | null
  toStatus: string
  comment: string
  actor: string
  at: string
}

export const commentKinds = ["comment", "correction", "document_request"] as const
export type CommentKind = (typeof commentKinds)[number]

export const verifierViews = ["queue", "review", "returned", "forwarded", "history"] as const
export type VerifierView = (typeof verifierViews)[number]

export const builtinFields = [
  ["first_name", "First name"],
  ["middle_name", "Middle name"],
  ["last_name", "Last name"],
  ["suffix", "Suffix"],
  ["date_of_birth", "Date of birth"],
  ["place_of_birth", "Place of birth"],
  ["sex", "Sex"],
  ["civil_status", "Civil status"],
  ["nationality", "Nationality"],
  ["address", "Address"],
  ["contact_number", "Contact number"],
  ["email", "Email"],
] as const

export type ApplicationComment = {
  code: string
  body: string
  kind: CommentKind
  fieldKey: string
  personCode: string | null
  author: string
  at: string
}

export type FieldCheck = {
  code: string
  personCode: string
  fieldKey: string
  result: "verified" | "correction"
  note: string
  reviewer: string
  current: boolean
  at: string
}

export type ReviewAccess = {
  canClaim: boolean
  canReview: boolean
  assignee: string | null
  blocksForward: boolean
}

export type ReviewDecision = {
  stage: "verification" | "final"
  decision: string
  reviewer: string
  at: string
}

export type FinalReviewAccess = {
  canClaim: boolean
  canReview: boolean
  assignee: string | null
}

export const finalViews = ["queue", "review", "returned", "approved", "signature", "serial"] as const
export type FinalView = (typeof finalViews)[number]

export type FinalCounts = {
  queue: number
  review: number
  returned: number
  approved: number
  signature: number
  signed: number
  serial: number
}

export type FinalList = {
  items: ApplicationSummary[]
  page: number
  pageSize: number
  total: number
  counts: FinalCounts
}

export type VerifierCounts = {
  queue: number
  review: number
  returned: number
  forwarded: number
  history: number
}

export type VerifierList = {
  items: ApplicationSummary[]
  page: number
  pageSize: number
  total: number
  counts: VerifierCounts
}

export type ApplicationDetail = {
  code: string
  reference: string | null
  status: ApplicationStatus
  editable: boolean
  submittedAt: string | null
  updatedAt: string
  persons: ApplicationPerson[]
  documents: ApplicationDocument[]
  fields: ApplicationField[]
  history: ApplicationHistory[]
  comments: ApplicationComment[]
  checks: FieldCheck[]
  review: ReviewAccess
  decisions: ReviewDecision[]
  finalReview: FinalReviewAccess
}

export type UploadTicket = {
  documentCode: string
  bucket: string
  path: string
  token: string
}

export type DownloadTicket = {
  url: string
  fileName: string
  expiresIn: number
}

export type ClientNotification = {
  code: string
  title: string
  body: string
  readAt: string | null
  createdAt: string
}

const mimeExtensions: Record<(typeof documentMimeTypes)[number], readonly string[]> = {
  "application/pdf": ["pdf"],
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
}

export function safeFileName(name: string, mimeType: string): string | null {
  const base = name.split(/[/\\]/).pop()?.trim() ?? ""
  const cleaned = base
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^\.+/, "")
    .slice(0, 120)
  const extension = cleaned.includes(".") ? cleaned.split(".").pop()?.toLowerCase() : ""
  const allowed = mimeExtensions[mimeType as (typeof documentMimeTypes)[number]]
  if (!cleaned || !extension || !allowed?.includes(extension)) return null
  return cleaned
}

const optionalCode = z.union([z.uuid(), z.literal(""), z.null()]).optional()

export const commentSchema = z
  .object({
    body: z.string().trim().min(1, "Enter a comment.").max(2000, "Use 2000 characters or fewer."),
    kind: z.enum(commentKinds),
    personCode: optionalCode,
    fieldKey: z.string().trim().max(80, "Use 80 characters or fewer.").optional(),
  })
  .refine((value) => !value.fieldKey || value.personCode, { path: ["personCode"], message: "Choose the individual for that field." })

export const returnSchema = z
  .object({
    instructions: z.string().trim().min(1, "Enter correction instructions.").max(2000, "Use 2000 characters or fewer."),
    personCode: optionalCode,
    fieldKey: z.string().trim().max(80, "Use 80 characters or fewer.").optional(),
    requestDocuments: z.boolean(),
  })
  .refine((value) => !value.fieldKey || value.personCode, { path: ["personCode"], message: "Choose the individual for that field." })

export const forwardSchema = z.object({
  comment: z.string().trim().max(2000, "Use 2000 characters or fewer.").optional(),
})

export const fieldCheckSchema = z.object({
  checks: z
    .array(
      z.object({
        personCode: z.uuid(),
        fieldKey: z.string().trim().min(1, "Choose a valid field.").max(80, "Use 80 characters or fewer."),
        result: z.enum(["verified", "correction"]),
        note: z.string().trim().max(500, "Use 500 characters or fewer.").optional(),
      }),
    )
    .min(1, "Choose a field result.")
    .max(100, "Choose a field result."),
})

export const assignSchema = z.object({
  verifierCode: z.uuid(),
})

export const finalAssignSchema = z.object({
  verifierCode: z.uuid(),
})

export const finalDecisionSchema = z.object({
  comment: z.string().trim().max(2000, "Use 2000 characters or fewer.").optional(),
})

export const finalReturnSchema = z.object({
  instructions: z.string().trim().min(1, "Enter correction instructions.").max(2000, "Use 2000 characters or fewer."),
  requestDocuments: z.boolean().optional(),
})

export function emptyFinalCounts(): FinalCounts {
  return { queue: 0, review: 0, returned: 0, approved: 0, signature: 0, signed: 0, serial: 0 }
}

export function emptyFinalReview(): FinalReviewAccess {
  return { canClaim: false, canReview: false, assignee: null }
}

export function emptyVerifierCounts(): VerifierCounts {
  return { queue: 0, review: 0, returned: 0, forwarded: 0, history: 0 }
}

export function personName(person: { firstName: string; middleName?: string; lastName: string; suffix?: string }): string {
  return [person.firstName, person.middleName, person.lastName, person.suffix].filter(Boolean).join(" ")
}
