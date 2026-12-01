import {
  applicationStatuses,
  emptyFinalCounts,
  finalAssignSchema,
  finalDecisionSchema,
  finalReturnSchema,
  finalViews,
  type FinalCounts,
  type FinalList,
  type FinalView,
} from "../../shared/application.ts"
import { HttpError, raiseToHttp } from "../http/errors.ts"
import { loadAccount } from "./accounts.ts"
import { getApplication } from "./applications.ts"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function text(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function isView(value: string): value is FinalView {
  return finalViews.some((view) => view === value)
}

function isStatus(value: string): value is FinalList["items"][number]["status"] {
  return applicationStatuses.some((status) => status === value)
}

async function call(result: { data: unknown; error: { message: string } | null }): Promise<unknown> {
  if (result.error) throw raiseToHttp(result.error)
  return result.data
}

async function finalVerifier(token: string) {
  const context = await loadAccount(token)
  if (context.account.mustChangePassword) {
    throw new HttpError(403, "password_change_required", "Change the temporary password before continuing.")
  }
  if (context.account.role !== "final_verifier") {
    throw new HttpError(403, "forbidden", "Only a final verifier can make this decision.")
  }
  return context
}

function countsFrom(value: unknown): FinalCounts {
  const counts = emptyFinalCounts()
  if (!isRecord(value)) return counts
  for (const key of Object.keys(counts) as (keyof FinalCounts)[]) {
    const count = value[key]
    counts[key] = typeof count === "number" ? count : Number(count) || 0
  }
  return counts
}

function parseList(data: unknown, filters: { page: number; pageSize: number }): FinalList {
  if (!isRecord(data) || !Array.isArray(data.items)) {
    throw new HttpError(500, "invalid_application", "The final review queue could not be read.")
  }
  return {
    items: data.items.map((item) => {
      if (!isRecord(item)) throw new HttpError(500, "invalid_application", "The final review queue could not be read.")
      const status = text(item.status)
      if (!isStatus(status)) throw new HttpError(500, "invalid_application", "The final review queue could not be read.")
      const lastEvent = isRecord(item.lastEvent) ? { label: text(item.lastEvent.label), at: text(item.lastEvent.at) } : null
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

export async function listFinalApplications(
  token: string,
  filters: { view: string; search: string; page: number; pageSize: number },
): Promise<FinalList> {
  const context = await finalVerifier(token)
  if (!isView(filters.view)) throw new HttpError(400, "invalid_request", "Choose a valid queue.")
  const data = await call(
    await context.client.rpc("list_final_applications", {
      queue_name: filters.view,
      search: filters.search,
      page_number: filters.page,
      page_size: filters.pageSize,
    }),
  )
  return parseList(data, filters)
}

export async function claimFinalApplication(token: string, code: string, ip: string | null) {
  const context = await finalVerifier(token)
  await call(await context.client.rpc("claim_final_application", { application_code: code, request_address: ip }))
  return getApplication(token, code)
}

export async function assignFinalApplication(token: string, code: string, input: unknown, ip: string | null) {
  const context = await loadAccount(token)
  if (context.account.mustChangePassword) {
    throw new HttpError(403, "password_change_required", "Change the temporary password before continuing.")
  }
  if (context.account.role !== "admin") {
    throw new HttpError(403, "forbidden", "Only an administrator can assign a final verifier.")
  }
  const parsed = finalAssignSchema.parse(input)
  await call(
    await context.client.rpc("assign_final_application", {
      application_code: code,
      verifier_code: parsed.verifierCode,
      request_address: ip,
    }),
  )
  return getApplication(token, code)
}

export async function approveApplication(token: string, code: string, input: unknown, ip: string | null) {
  const context = await finalVerifier(token)
  const parsed = finalDecisionSchema.parse(input ?? {})
  await call(
    await context.client.rpc("final_approve_application", {
      application_code: code,
      review_comment: parsed.comment ?? "",
      request_address: ip,
    }),
  )
  return getApplication(token, code)
}

export async function returnToVerifier(token: string, code: string, input: unknown, ip: string | null) {
  const context = await finalVerifier(token)
  const parsed = finalReturnSchema.parse(input)
  await call(
    await context.client.rpc("return_to_verifier", {
      application_code: code,
      instructions: parsed.instructions,
      request_address: ip,
    }),
  )
  return getApplication(token, code)
}

export async function returnToClient(token: string, code: string, input: unknown, ip: string | null) {
  const context = await finalVerifier(token)
  const parsed = finalReturnSchema.parse(input)
  await call(
    await context.client.rpc("return_to_client", {
      application_code: code,
      instructions: parsed.instructions,
      request_documents: parsed.requestDocuments === true,
      request_address: ip,
    }),
  )
  return getApplication(token, code)
}
