import {
  applicationStatuses,
  assignSchema,
  commentSchema,
  emptyVerifierCounts,
  fieldCheckSchema,
  forwardSchema,
  returnSchema,
  verifierViews,
  type VerifierCounts,
  type VerifierList,
  type VerifierView,
} from "../../shared/application.ts"
import { createRateLimiter } from "../auth/rate-limit.ts"
import { HttpError, raiseToHttp } from "../http/errors.ts"
import { loadAccount } from "./accounts.ts"
import { getApplication } from "./applications.ts"

const commentLimiter = createRateLimiter(30, 10 * 60 * 1000)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function text(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function isView(value: string): value is VerifierView {
  return verifierViews.some((view) => view === value)
}

function isStatus(value: string): value is VerifierList["items"][number]["status"] {
  return applicationStatuses.some((status) => status === value)
}

async function call(result: { data: unknown; error: { message: string } | null }): Promise<unknown> {
  if (result.error) throw raiseToHttp(result.error)
  return result.data
}

async function verifier(token: string) {
  const context = await loadAccount(token)
  if (context.account.mustChangePassword) {
    throw new HttpError(403, "password_change_required", "Change the temporary password before continuing.")
  }
  if (context.account.role !== "verifier") {
    throw new HttpError(403, "forbidden", "Only a verifier can review an application.")
  }
  return context
}

function countsFrom(value: unknown): VerifierCounts {
  const counts = emptyVerifierCounts()
  if (!isRecord(value)) return counts
  for (const view of verifierViews) {
    const count = value[view]
    counts[view] = typeof count === "number" ? count : Number(count) || 0
  }
  return counts
}

function optionalCode(value: string | null | undefined): string | null {
  return value ? value : null
}

export async function listVerifierApplications(
  token: string,
  filters: { view: string; search: string; page: number; pageSize: number },
): Promise<VerifierList> {
  const context = await verifier(token)
  if (!isView(filters.view)) throw new HttpError(400, "invalid_request", "Choose a valid queue.")
  const data = await call(
    await context.client.rpc("list_verifier_applications", {
      queue_name: filters.view,
      search: filters.search,
      page_number: filters.page,
      page_size: filters.pageSize,
    }),
  )
  if (!isRecord(data) || !Array.isArray(data.items)) {
    throw new HttpError(500, "invalid_application", "The verification queue could not be read.")
  }
  return {
    items: data.items.map((item) => {
      if (!isRecord(item)) throw new HttpError(500, "invalid_application", "The verification queue could not be read.")
      const lastEvent = isRecord(item.lastEvent) ? { label: text(item.lastEvent.label), at: text(item.lastEvent.at) } : null
      const status = text(item.status)
      if (!isStatus(status)) {
        throw new HttpError(500, "invalid_application", "The verification queue could not be read.")
      }
      return {
        code: text(item.code),
        reference: typeof item.reference === "string" ? item.reference : null,
        status,
        submittedAt: typeof item.submittedAt === "string" ? item.submittedAt : null,
        updatedAt: text(item.updatedAt),
        personCount: Number(item.personCount) || 0,
        documentCount: Number(item.documentCount) || 0,
        lastEvent,
      }
    }),
    page: typeof data.page === "number" ? data.page : filters.page,
    pageSize: typeof data.pageSize === "number" ? data.pageSize : filters.pageSize,
    total: typeof data.total === "number" ? data.total : Number(data.total) || 0,
    counts: countsFrom(data.counts),
  }
}

export async function claimApplication(token: string, code: string, ip: string | null) {
  const context = await verifier(token)
  await call(await context.client.rpc("claim_application", { application_code: code, request_address: ip }))
  return getApplication(token, code)
}

export async function assignApplication(token: string, code: string, input: unknown, ip: string | null) {
  const context = await loadAccount(token)
  if (context.account.mustChangePassword) {
    throw new HttpError(403, "password_change_required", "Change the temporary password before continuing.")
  }
  if (context.account.role !== "admin") {
    throw new HttpError(403, "forbidden", "Only an administrator can assign a verifier.")
  }
  const parsed = assignSchema.parse(input)
  await call(
    await context.client.rpc("assign_application", {
      application_code: code,
      verifier_code: parsed.verifierCode,
      request_address: ip,
    }),
  )
  return getApplication(token, code)
}

export async function saveFieldChecks(token: string, code: string, input: unknown, ip: string | null) {
  const context = await verifier(token)
  const parsed = fieldCheckSchema.parse(input)
  await call(
    await context.client.rpc("save_field_checks", {
      application_code: code,
      checks: parsed.checks,
      request_address: ip,
    }),
  )
  return getApplication(token, code)
}

export async function addComment(token: string, code: string, input: unknown, ip: string | null) {
  const context = await verifier(token)
  if (!commentLimiter.allow(context.authUserId)) {
    throw new HttpError(429, "rate_limited", "Too many comments were added. Wait a few minutes and try again.")
  }
  const parsed = commentSchema.parse(input)
  await call(
    await context.client.rpc("add_application_comment", {
      application_code: code,
      person_code: optionalCode(parsed.personCode),
      field_key: parsed.fieldKey ?? "",
      comment_kind: parsed.kind,
      comment_body: parsed.body,
      request_address: ip,
    }),
  )
  return getApplication(token, code)
}

export async function returnApplication(token: string, code: string, input: unknown, ip: string | null) {
  const context = await verifier(token)
  const parsed = returnSchema.parse(input)
  await call(
    await context.client.rpc("return_application", {
      application_code: code,
      instructions: parsed.instructions,
      person_code: optionalCode(parsed.personCode),
      field_key: parsed.fieldKey ?? "",
      request_documents: parsed.requestDocuments,
      request_address: ip,
    }),
  )
  return getApplication(token, code)
}

export async function forwardApplication(token: string, code: string, input: unknown, ip: string | null) {
  const context = await verifier(token)
  const parsed = forwardSchema.parse(input)
  await call(
    await context.client.rpc("forward_application", {
      application_code: code,
      review_comment: parsed.comment ?? "",
      request_address: ip,
    }),
  )
  return getApplication(token, code)
}
