import {
  applicationBucket,
  applicationStatuses,
  documentConfirmSchema,
  documentPrepareSchema,
  emptyApplicationCounts,
  fieldSchema,
  fieldUpdateSchema,
  isEditableStatus,
  maxDocumentBytes,
  personSchema,
  safeFileName,
  type ApplicationComment,
  type ApplicationCounts,
  type ApplicationDetail,
  type ApplicationDocument,
  type ApplicationField,
  type ApplicationList,
  type ApplicationStatus,
  type ClientNotification,
  type DownloadTicket,
  type FieldCheck,
  type FinalReviewAccess,
  type PersonInput,
  type ReviewAccess,
  type ReviewDecision,
  type UploadTicket,
} from "../../shared/application.ts"
import { createRateLimiter } from "../auth/rate-limit.ts"
import { HttpError, raiseToHttp } from "../http/errors.ts"
import { createAdminClient } from "../supabase/clients.ts"
import { loadAccount } from "./accounts.ts"

const createLimiter = createRateLimiter(30, 10 * 60 * 1000)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function text(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function isStatus(value: string): value is ApplicationStatus {
  return applicationStatuses.some((status) => status === value)
}

async function viewer(token: string) {
  const context = await loadAccount(token)
  if (context.account.mustChangePassword) {
    throw new HttpError(403, "password_change_required", "Change the temporary password before continuing.")
  }
  if (!["admin", "client", "verifier", "final_verifier"].includes(context.account.role)) {
    throw new HttpError(403, "forbidden", "You do not have access to applications.")
  }
  return context
}

async function reader(token: string) {
  const context = await viewer(token)
  if (context.account.role !== "admin" && context.account.role !== "client") {
    throw new HttpError(403, "forbidden", "You do not have access to applications.")
  }
  return context
}

async function owner(token: string) {
  const context = await reader(token)
  if (context.account.role !== "client") {
    throw new HttpError(403, "forbidden", "Only a client can change an application.")
  }
  return context
}

async function call(result: { data: unknown; error: { message: string } | null }): Promise<unknown> {
  if (result.error) throw raiseToHttp(result.error)
  return result.data
}

function countsFrom(value: unknown): ApplicationCounts {
  const counts = emptyApplicationCounts()
  if (!isRecord(value)) return counts
  for (const status of applicationStatuses) {
    const count = value[status]
    counts[status] = typeof count === "number" ? count : Number(count) || 0
  }
  return counts
}

function parseSummary(value: unknown) {
  if (!isRecord(value) || !isStatus(text(value.status))) {
    throw new HttpError(500, "invalid_application", "The application record could not be read.")
  }
  const lastEvent = isRecord(value.lastEvent)
    ? { label: text(value.lastEvent.label), at: text(value.lastEvent.at) }
    : null
  return {
    code: text(value.code),
    reference: typeof value.reference === "string" ? value.reference : null,
    status: text(value.status) as ApplicationStatus,
    submittedAt: typeof value.submittedAt === "string" ? value.submittedAt : null,
    updatedAt: text(value.updatedAt),
    personCount: Number(value.personCount) || 0,
    documentCount: Number(value.documentCount) || 0,
    lastEvent,
  }
}

function parseField(value: unknown): ApplicationField {
  if (!isRecord(value)) throw new HttpError(500, "invalid_application", "The field record could not be read.")
  const dataType = text(value.dataType)
  if (!["text", "date", "number", "boolean", "select"].includes(dataType)) {
    throw new HttpError(500, "invalid_application", "The field record could not be read.")
  }
  return {
    code: text(value.code),
    key: text(value.key),
    label: text(value.label),
    dataType: dataType as ApplicationField["dataType"],
    required: value.required === true,
    position: Number(value.position) || 0,
    active: value.active !== false,
    options: Array.isArray(value.options) ? value.options.filter((item) => typeof item === "string") : [],
  }
}

function parseDocument(value: unknown): ApplicationDocument {
  if (!isRecord(value)) throw new HttpError(500, "invalid_application", "The document record could not be read.")
  return {
    code: text(value.code),
    fileName: text(value.fileName),
    mimeType: text(value.mimeType),
    sizeBytes: Number(value.sizeBytes) || 0,
    personCode: typeof value.personCode === "string" ? value.personCode : null,
    createdAt: text(value.createdAt),
    applicationCode: typeof value.applicationCode === "string" ? value.applicationCode : undefined,
    applicationReference: typeof value.applicationReference === "string" ? value.applicationReference : null,
  }
}

function parseDetail(value: unknown): ApplicationDetail {
  if (!isRecord(value) || !isStatus(text(value.status))) {
    throw new HttpError(500, "invalid_application", "The application record could not be read.")
  }
  const persons = Array.isArray(value.persons) ? value.persons : []
  const documents = Array.isArray(value.documents) ? value.documents : []
  const fields = Array.isArray(value.fields) ? value.fields : []
  const history = Array.isArray(value.history) ? value.history : []
  return {
    code: text(value.code),
    reference: typeof value.reference === "string" ? value.reference : null,
    status: text(value.status) as ApplicationStatus,
    editable: value.editable === true,
    submittedAt: typeof value.submittedAt === "string" ? value.submittedAt : null,
    updatedAt: text(value.updatedAt),
    persons: persons.map((person) => {
      if (!isRecord(person)) throw new HttpError(500, "invalid_application", "The application record could not be read.")
      const fieldValues = Array.isArray(person.fieldValues) ? person.fieldValues : []
      return {
        code: text(person.code),
        sequence: Number(person.sequence) || 0,
        firstName: text(person.firstName),
        middleName: text(person.middleName),
        lastName: text(person.lastName),
        suffix: text(person.suffix),
        dateOfBirth: text(person.dateOfBirth),
        placeOfBirth: text(person.placeOfBirth),
        sex: text(person.sex) as PersonInput["sex"],
        civilStatus: text(person.civilStatus) as PersonInput["civilStatus"],
        nationality: text(person.nationality),
        address: text(person.address),
        contactNumber: text(person.contactNumber),
        email: text(person.email),
        fieldValues: fieldValues.map((entry) => {
          const record = isRecord(entry) ? entry : {}
          return {
            fieldCode: text(record.fieldCode),
            key: text(record.key),
            label: text(record.label),
            value: text(record.value),
          }
        }),
      }
    }),
    documents: documents.map((document) => parseDocument(document)),
    fields: fields.map((field) => parseField(field)),
    history: history.map((entry) => {
      const record = isRecord(entry) ? entry : {}
      return {
        fromStatus: typeof record.fromStatus === "string" ? record.fromStatus : null,
        toStatus: text(record.toStatus),
        comment: text(record.comment),
        actor: text(record.actor) || "System",
        at: text(record.at),
      }
    }),
    comments: (Array.isArray(value.comments) ? value.comments : []).map((entry) => parseComment(entry)),
    checks: (Array.isArray(value.checks) ? value.checks : []).map((entry) => parseCheck(entry)),
    review: parseReview(value.review),
    decisions: (Array.isArray(value.decisions) ? value.decisions : []).map((entry) => parseDecision(entry)),
    finalReview: parseFinalReview(value.finalReview),
  }
}

function parseDecision(value: unknown): ReviewDecision {
  const record = isRecord(value) ? value : {}
  return {
    stage: record.stage === "final" ? "final" : "verification",
    decision: text(record.decision),
    reviewer: text(record.reviewer) || "Reviewer",
    at: text(record.at),
  }
}

function parseFinalReview(value: unknown): FinalReviewAccess {
  const record = isRecord(value) ? value : {}
  return {
    canClaim: record.canClaim === true,
    canReview: record.canReview === true,
    assignee: typeof record.assignee === "string" ? record.assignee : null,
  }
}

function parseComment(value: unknown): ApplicationComment {
  const record = isRecord(value) ? value : {}
  const kind = text(record.kind)
  return {
    code: text(record.code),
    body: text(record.body),
    kind: kind === "correction" || kind === "document_request" ? kind : "comment",
    fieldKey: text(record.fieldKey),
    personCode: typeof record.personCode === "string" ? record.personCode : null,
    author: text(record.author) || "Verifier",
    at: text(record.at),
  }
}

function parseCheck(value: unknown): FieldCheck {
  const record = isRecord(value) ? value : {}
  return {
    code: text(record.code),
    personCode: text(record.personCode),
    fieldKey: text(record.fieldKey),
    result: record.result === "correction" ? "correction" : "verified",
    note: text(record.note),
    reviewer: text(record.reviewer) || "Verifier",
    current: record.current === true,
    at: text(record.at),
  }
}

function parseReview(value: unknown): ReviewAccess {
  const record = isRecord(value) ? value : {}
  return {
    canClaim: record.canClaim === true,
    canReview: record.canReview === true,
    assignee: typeof record.assignee === "string" ? record.assignee : null,
    blocksForward: record.blocksForward === true,
  }
}

function personArgs(applicationCode: string, personCode: string | null, input: PersonInput, ip: string | null) {
  return {
    application_code: applicationCode,
    person_code: personCode,
    first_name: input.firstName,
    middle_name: input.middleName,
    last_name: input.lastName,
    suffix: input.suffix,
    date_of_birth: input.dateOfBirth || null,
    place_of_birth: input.placeOfBirth,
    sex: input.sex,
    civil_status: input.civilStatus,
    nationality: input.nationality,
    address: input.address,
    contact_number: input.contactNumber,
    email: input.email,
    field_values: input.fieldValues,
    request_address: ip,
  }
}

export async function listApplications(
  token: string,
  filters: { search: string; status: string; page: number; pageSize: number },
): Promise<ApplicationList> {
  const context = await reader(token)
  if (filters.status && !isStatus(filters.status)) {
    throw new HttpError(400, "invalid_request", "Choose a valid status.")
  }
  const data = await call(
    await context.client.rpc("list_applications", {
      search: filters.search,
      status_filter: filters.status,
      page_number: filters.page,
      page_size: filters.pageSize,
    }),
  )
  if (!isRecord(data) || !Array.isArray(data.items)) {
    throw new HttpError(500, "invalid_application", "The application list could not be read.")
  }
  return {
    items: data.items.map((item) => parseSummary(item)),
    page: typeof data.page === "number" ? data.page : filters.page,
    pageSize: typeof data.pageSize === "number" ? data.pageSize : filters.pageSize,
    total: typeof data.total === "number" ? data.total : Number(data.total) || 0,
    counts: countsFrom(data.counts),
  }
}

export async function getApplication(token: string, code: string): Promise<ApplicationDetail> {
  const context = await viewer(token)
  const data = await call(await context.client.rpc("get_application", { application_code: code }))
  if (data === null) throw new HttpError(404, "not_found", "Application not found.")
  return parseDetail(data)
}

export async function createApplication(token: string, ip: string | null): Promise<ApplicationDetail> {
  const context = await owner(token)
  if (!createLimiter.allow(context.authUserId)) {
    throw new HttpError(429, "rate_limited", "Too many applications were started. Wait a few minutes and try again.")
  }
  const code = await call(await context.client.rpc("create_application", { request_address: ip }))
  if (typeof code !== "string") throw new HttpError(400, "not_saved", "The application could not be created.")
  return getApplication(token, code)
}

export async function savePerson(
  token: string,
  applicationCode: string,
  personCode: string | null,
  input: unknown,
  ip: string | null,
): Promise<ApplicationDetail> {
  const context = await owner(token)
  const parsed = personSchema.parse(input)
  const saved = await call(await context.client.rpc("save_application_person", personArgs(applicationCode, personCode, parsed, ip)))
  if (typeof saved !== "string") throw new HttpError(400, "not_saved", "The individual could not be saved.")
  return getApplication(token, applicationCode)
}

export async function removePerson(token: string, applicationCode: string, personCode: string, ip: string | null): Promise<ApplicationDetail> {
  const context = await owner(token)
  await call(
    await context.client.rpc("remove_application_person", {
      application_code: applicationCode,
      person_code: personCode,
      request_address: ip,
    }),
  )
  return getApplication(token, applicationCode)
}

export async function submitApplication(token: string, code: string, ip: string | null): Promise<ApplicationDetail> {
  const context = await owner(token)
  const reference = await call(
    await context.client.rpc("submit_application", { application_code: code, request_address: ip }),
  )
  if (typeof reference !== "string") throw new HttpError(400, "not_saved", "The application could not be submitted.")
  return getApplication(token, code)
}

export async function prepareDocument(token: string, applicationCode: string, input: unknown): Promise<UploadTicket> {
  await owner(token)
  const parsed = documentPrepareSchema.parse(input)
  const detail = await getApplication(token, applicationCode)
  if (!isEditableStatus(detail.status) || !detail.editable) {
    throw new HttpError(409, "not_editable", "This application can no longer be changed.")
  }
  if (parsed.personCode && !detail.persons.some((person) => person.code === parsed.personCode)) {
    throw new HttpError(404, "not_found", "Individual not found.")
  }
  if (detail.documents.length >= 30) {
    throw new HttpError(400, "invalid_request", "This application already has the maximum number of documents.")
  }
  const fileName = safeFileName(parsed.fileName, parsed.mimeType)
  if (!fileName) throw new HttpError(400, "invalid_request", "Use a PDF, PNG, or JPEG file.")
  if (parsed.sizeBytes > maxDocumentBytes) {
    throw new HttpError(400, "invalid_request", "Files must be 50 MB or smaller.")
  }

  const documentCode = crypto.randomUUID()
  const path = `${applicationCode}/${documentCode}/${fileName}`
  const admin = createAdminClient()
  const signed = await admin.storage.from(applicationBucket).createSignedUploadUrl(path)
  if (signed.error || !signed.data) {
    throw new HttpError(503, "storage_unavailable", "Document storage is not available.")
  }

  return { documentCode, bucket: applicationBucket, path, token: signed.data.token }
}

export async function confirmDocument(
  token: string,
  applicationCode: string,
  documentCode: string,
  input: unknown,
  ip: string | null,
): Promise<ApplicationDetail> {
  const context = await owner(token)
  const parsed = documentConfirmSchema.parse(input)
  const detail = await getApplication(token, applicationCode)
  if (!detail.editable) throw new HttpError(409, "not_editable", "This application can no longer be changed.")

  const admin = createAdminClient()
  const folder = `${applicationCode}/${documentCode}`
  const listed = await admin.storage.from(applicationBucket).list(folder)
  const fileName = safeFileName(parsed.fileName, parsed.mimeType)
  const object = listed.data?.find((item) => item.name === fileName)
  if (listed.error || !fileName || !object) throw new HttpError(400, "invalid_request", "The file was not uploaded.")
  const info = await admin.storage.from(applicationBucket).info(`${folder}/${object.name}`)
  const size = info.data?.size ?? 0
  const contentType = info.data?.contentType || parsed.mimeType
  if (info.error || size < 1 || size > maxDocumentBytes || size !== parsed.sizeBytes) {
    await admin.storage.from(applicationBucket).remove([`${folder}/${object.name}`])
    throw new HttpError(400, "invalid_request", "The uploaded file could not be accepted.")
  }
  if (contentType !== parsed.mimeType || !["application/pdf", "image/png", "image/jpeg"].includes(contentType)) {
    await admin.storage.from(applicationBucket).remove([`${folder}/${object.name}`])
    throw new HttpError(400, "invalid_request", "Use a PDF, PNG, or JPEG file.")
  }

  await call(
    await context.client.rpc("record_application_document", {
      application_code: applicationCode,
      document_code: documentCode,
      person_code: parsed.personCode,
      storage_path: `${folder}/${object.name}`,
      file_name: object.name,
      mime_type: contentType,
      size_bytes: size,
      sha256: parsed.sha256.toLowerCase(),
      request_address: ip,
    }),
  )
  return getApplication(token, applicationCode)
}

export async function removeDocument(
  token: string,
  applicationCode: string,
  documentCode: string,
  ip: string | null,
): Promise<ApplicationDetail> {
  const context = await owner(token)
  const storagePath = await call(
    await context.client.rpc("remove_application_document", {
      application_code: applicationCode,
      document_code: documentCode,
      request_address: ip,
    }),
  )
  if (typeof storagePath === "string") {
    const admin = createAdminClient()
    await admin.storage.from(applicationBucket).remove([storagePath])
  }
  return getApplication(token, applicationCode)
}

export async function documentDownload(token: string, applicationCode: string, documentCode: string): Promise<DownloadTicket> {
  const context = await viewer(token)
  const storagePath = await call(
    await context.client.rpc("application_document_path", {
      application_code: applicationCode,
      document_code: documentCode,
    }),
  )
  if (typeof storagePath !== "string") throw new HttpError(404, "not_found", "Document not found.")
  const fileName = storagePath.split("/").pop() || "document"
  const admin = createAdminClient()
  const signed = await admin.storage.from(applicationBucket).createSignedUrl(storagePath, 120, { download: fileName })
  if (signed.error || !signed.data) throw new HttpError(503, "storage_unavailable", "Document storage is not available.")
  return { url: signed.data.signedUrl, fileName, expiresIn: 120 }
}

export async function listDocuments(token: string): Promise<ApplicationDocument[]> {
  const context = await owner(token)
  const data = await call(await context.client.rpc("list_application_documents"))
  if (!Array.isArray(data)) throw new HttpError(500, "invalid_application", "The document list could not be read.")
  return data.map((item) => parseDocument(item))
}

export async function listFields(token: string): Promise<ApplicationField[]> {
  const context = await reader(token)
  const data = await call(await context.client.rpc("list_application_fields"))
  if (!Array.isArray(data)) throw new HttpError(500, "invalid_application", "The field list could not be read.")
  return data.map((item) => parseField(item))
}

export async function saveField(token: string, code: string | null, input: unknown, ip: string | null): Promise<ApplicationField[]> {
  const context = await loadAccount(token)
  if (context.account.role !== "admin" || context.account.mustChangePassword) {
    throw new HttpError(403, "forbidden", "You do not have access to application fields.")
  }
  const parsed = code ? fieldUpdateSchema.parse(input) : fieldSchema.parse(input)
  const saved = await call(
    await context.client.rpc("save_application_field", {
      field_code: code,
      field_key: "key" in parsed ? parsed.key : "",
      field_label: parsed.label,
      data_type: parsed.dataType,
      is_required: parsed.required,
      field_position: parsed.position,
      is_active: "active" in parsed ? parsed.active : true,
      options: parsed.options,
      request_address: ip,
    }),
  )
  if (typeof saved !== "string") throw new HttpError(400, "not_saved", "The field could not be saved.")
  return listFields(token)
}

export async function listNotifications(token: string): Promise<ClientNotification[]> {
  const context = await reader(token)
  const data = await call(await context.client.rpc("list_notifications"))
  if (!Array.isArray(data)) throw new HttpError(500, "invalid_application", "Notifications could not be read.")
  return data.map((entry) => {
    const record = isRecord(entry) ? entry : {}
    return {
      code: text(record.code),
      title: text(record.title),
      body: text(record.body),
      readAt: typeof record.readAt === "string" ? record.readAt : null,
      createdAt: text(record.createdAt),
    }
  })
}

export async function markNotificationRead(token: string, code: string): Promise<ClientNotification[]> {
  const context = await reader(token)
  await call(await context.client.rpc("mark_notification_read", { notification_code: code }))
  return listNotifications(token)
}
