import { statusLabels, type ApplicationStatus } from "../../shared/application.ts"
import {
  applicationReportQuery,
  emptyOperationsReport,
  reportActivitySummary,
  serialReportQuery,
  signatureReportQuery,
  type ApplicationReportRow,
  type OperationsReport,
  type ReportPage,
  type SerialReportRow,
  type SignatureReportRow,
} from "../../shared/report.ts"
import { validationLabel, validationResults, type ValidationResult } from "../../shared/signature.ts"
import { HttpError, raiseToHttp } from "../http/errors.ts"
import { reportFilename, toCsv } from "../reports/csv.ts"
import { loadAccount } from "./accounts.ts"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function text(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function count(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

async function call(result: { data: unknown; error: { message: string } | null }): Promise<unknown> {
  if (result.error) throw raiseToHttp(result.error)
  return result.data
}

async function admin(token: string) {
  const context = await loadAccount(token)
  if (context.account.mustChangePassword) {
    throw new HttpError(403, "password_change_required", "Change the temporary password before continuing.")
  }
  if (context.account.role !== "admin") {
    throw new HttpError(403, "forbidden", "Only an administrator can view reports.")
  }
  return context
}

function page<T>(value: unknown, mapItem: (item: unknown) => T, failure: string): ReportPage<T> {
  if (!isRecord(value) || !Array.isArray(value.items)) throw new HttpError(500, "invalid_report", failure)
  return {
    items: value.items.map(mapItem),
    page: count(value.page) || 1,
    pageSize: count(value.pageSize) || 20,
    total: count(value.total),
  }
}

function isStatus(value: string): value is ApplicationStatus {
  return (statusLabels as Record<string, string>)[value] !== undefined
}

function applicationRow(value: unknown): ApplicationReportRow {
  if (!isRecord(value) || !isStatus(text(value.status)) || !text(value.code)) {
    throw new HttpError(500, "invalid_report", "The application report could not be read.")
  }
  return {
    code: text(value.code),
    reference: text(value.reference) || null,
    status: text(value.status) as ApplicationStatus,
    clientName: text(value.clientName),
    personCount: count(value.personCount),
    submittedAt: text(value.submittedAt) || null,
    updatedAt: text(value.updatedAt),
  }
}

function serialRow(value: unknown): SerialReportRow {
  if (!isRecord(value)) throw new HttpError(500, "invalid_report", "The serial number report could not be read.")
  const source = text(value.source)
  const state = text(value.state)
  if ((source !== "generated" && source !== "uploaded") || (state !== "available" && state !== "assigned" && state !== "voided")) {
    throw new HttpError(500, "invalid_report", "The serial number report could not be read.")
  }
  return {
    serial: text(value.serial),
    source,
    state,
    personName: text(value.personName) || null,
    applicationCode: text(value.applicationCode) || null,
    reference: text(value.reference) || null,
    assignedAt: text(value.assignedAt) || null,
    createdAt: text(value.createdAt),
  }
}

function isValidation(value: string): value is ValidationResult {
  return validationResults.some((item) => item === value)
}

function signatureRow(value: unknown): SignatureReportRow {
  if (!isRecord(value) || !isValidation(text(value.validationResult))) {
    throw new HttpError(500, "invalid_report", "The signature report could not be read.")
  }
  const integrity = text(value.integrity)
  const trust = text(value.trust)
  if ((integrity !== "VALID" && integrity !== "INVALID") || (trust !== "UNTRUSTED" && trust !== "EXPIRED" && trust !== "INVALID")) {
    throw new HttpError(500, "invalid_report", "The signature report could not be read.")
  }
  return {
    code: text(value.code),
    applicationCode: text(value.applicationCode),
    reference: text(value.reference) || null,
    signerName: text(value.signerName),
    certificateSerial: text(value.certificateSerial),
    validationResult: text(value.validationResult) as ValidationResult,
    integrity,
    trust,
    signedAt: text(value.signedAt),
  }
}

function counts(value: unknown): OperationsReport["applications"] {
  const report = emptyOperationsReport().applications
  const source = isRecord(value) ? value : {}
  for (const status of Object.keys(report) as ApplicationStatus[]) {
    report[status] = count(source[status])
  }
  return report
}

function bucket(value: unknown, keys: readonly string[]): Record<string, number> {
  const source = isRecord(value) ? value : {}
  return Object.fromEntries(keys.map((key) => [key, count(source[key])]))
}

export async function operationsReport(token: string): Promise<OperationsReport> {
  const context = await admin(token)
  const data = await call(await context.client.rpc("report_dashboard"))
  if (!isRecord(data)) throw new HttpError(500, "invalid_report", "The operations report could not be read.")
  const serials = bucket(data.serials, ["available", "assigned", "voided"])
  const signatures = bucket(data.signatures, ["total", "untrusted", "invalid", "expired", "revoked"])
  const accounts = bucket(data.accounts, ["total", "active", "admin", "client", "verifier", "finalVerifier"])
  const activities = Array.isArray(data.activities) ? data.activities : []
  return {
    applications: counts(data.applications),
    individuals: count(data.individuals),
    serials: { available: serials.available ?? 0, assigned: serials.assigned ?? 0, voided: serials.voided ?? 0 },
    signatures: {
      total: signatures.total ?? 0,
      untrusted: signatures.untrusted ?? 0,
      invalid: signatures.invalid ?? 0,
      expired: signatures.expired ?? 0,
      revoked: signatures.revoked ?? 0,
    },
    accounts: {
      total: accounts.total ?? 0,
      active: accounts.active ?? 0,
      admin: accounts.admin ?? 0,
      client: accounts.client ?? 0,
      verifier: accounts.verifier ?? 0,
      finalVerifier: accounts.finalVerifier ?? 0,
    },
    activities: activities.map((item) => {
      if (!isRecord(item) || !text(item.code)) {
        throw new HttpError(500, "invalid_report", "The operations report could not be read.")
      }
      return {
        code: text(item.code),
        summary: reportActivitySummary(text(item.action), text(item.resourceId)),
        at: text(item.at),
      }
    }),
  }
}

export async function applicationReport(token: string, input: unknown): Promise<ReportPage<ApplicationReportRow>> {
  const parsed = applicationReportQuery.parse(input)
  const context = await admin(token)
  return page(
    await call(await context.client.rpc("report_applications", reportArguments(parsed, { status_filter: parsed.status }))),
    applicationRow,
    "The application report could not be read.",
  )
}

export async function serialReport(token: string, input: unknown): Promise<ReportPage<SerialReportRow>> {
  const parsed = serialReportQuery.parse(input)
  const context = await admin(token)
  return page(
    await call(
      await context.client.rpc("report_serial_numbers", {
        ...reportArguments(parsed),
        state_filter: parsed.state,
        source_filter: parsed.source,
      }),
    ),
    serialRow,
    "The serial number report could not be read.",
  )
}

export async function signatureReport(token: string, input: unknown): Promise<ReportPage<SignatureReportRow>> {
  const parsed = signatureReportQuery.parse(input)
  const context = await admin(token)
  return page(
    await call(await context.client.rpc("report_signatures", reportArguments(parsed, { result_filter: parsed.result }))),
    signatureRow,
    "The signature report could not be read.",
  )
}

export async function applicationReportCsv(token: string, input: unknown): Promise<{ filename: string; body: string }> {
  const parsed = applicationReportQuery.parse(input)
  const exported = await exportedPage(token, "report_applications", reportArguments(parsed, { status_filter: parsed.status }), applicationRow)
  return {
    filename: reportFilename("applications"),
    body: toCsv([
      ["Reference", "Status", "Client", "Individuals", "Submitted", "Updated", "Application code"],
      ...exported.map((row) => [
        row.reference ?? "",
        statusLabels[row.status],
        row.clientName,
        String(row.personCount),
        row.submittedAt ?? "",
        row.updatedAt,
        row.code,
      ]),
    ]),
  }
}

export async function serialReportCsv(token: string, input: unknown): Promise<{ filename: string; body: string }> {
  const parsed = serialReportQuery.parse(input)
  const exported = await exportedPage(
    token,
    "report_serial_numbers",
    { ...reportArguments(parsed), state_filter: parsed.state, source_filter: parsed.source },
    serialRow,
  )
  return {
    filename: reportFilename("serial-numbers"),
    body: toCsv([
      ["Serial number", "Source", "State", "Individual", "Application", "Assigned", "Created"],
      ...exported.map((row) => [
        row.serial,
        row.source,
        row.state,
        row.personName ?? "",
        row.reference ?? "",
        row.assignedAt ?? "",
        row.createdAt,
      ]),
    ]),
  }
}

export async function signatureReportCsv(token: string, input: unknown): Promise<{ filename: string; body: string }> {
  const parsed = signatureReportQuery.parse(input)
  const exported = await exportedPage(token, "report_signatures", reportArguments(parsed, { result_filter: parsed.result }), signatureRow)
  return {
    filename: reportFilename("signatures"),
    body: toCsv([
      ["Application", "Signer", "Certificate serial", "Result", "Integrity", "Trust", "Signed", "Signature code"],
      ...exported.map((row) => [
        row.reference ?? "",
        row.signerName,
        row.certificateSerial,
        validationLabel(row.validationResult),
        row.integrity,
        row.trust,
        row.signedAt,
        row.code,
      ]),
    ]),
  }
}

function reportArguments(input: { search: string; from: string; to: string; page: number; pageSize: number }, extra: Record<string, string> = {}) {
  return {
    search: input.search,
    from_date: input.from,
    to_date: input.to,
    page_number: input.page,
    page_size: input.pageSize,
    for_export: false,
    ...extra,
  }
}

async function exportedPage<T>(
  token: string,
  name: "report_applications" | "report_serial_numbers" | "report_signatures",
  args: Record<string, unknown>,
  mapItem: (item: unknown) => T,
): Promise<T[]> {
  const context = await admin(token)
  const data = await call(await context.client.rpc(name, { ...args, page_number: 1, page_size: 50, for_export: true }))
  return page(data, mapItem, "The report could not be exported.").items
}
