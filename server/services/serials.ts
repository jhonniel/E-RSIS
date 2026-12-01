import {
  generateSerialsSchema,
  serialFileSchema,
  serialSettingsSchema,
  voidSerialSchema,
  type InventoryList,
  type InventorySerial,
  type IssuedSerial,
  type IssuedSerialList,
  type SerialPreview,
  type SerialPreviewRow,
  type SerialSettings,
} from "../../shared/serial.ts"
import type { ApplicationDetail } from "../../shared/application.ts"
import { createRateLimiter } from "../auth/rate-limit.ts"
import { HttpError, raiseToHttp } from "../http/errors.ts"
import { decodeSerialFile, parseSerialFile, SerialFileError } from "../serials/parse.ts"
import { loadAccount } from "./accounts.ts"
import { getApplication } from "./applications.ts"

const serialLimiter = createRateLimiter(20, 10 * 60 * 1000)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function text(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function numberValue(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return Number.NaN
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
  if (!serialLimiter.allow(context.account.code)) {
    throw new HttpError(429, "rate_limited", "Too many serial number changes. Wait a few minutes and try again.")
  }
}

function parseSettings(value: unknown): SerialSettings | null {
  if (value === null || value === undefined) return null
  if (!isRecord(value) || text(value.yearFormat) !== "YYYY") {
    throw new HttpError(500, "invalid_serial", "The numbering format could not be read.")
  }
  const startingSequence = numberValue(value.startingSequence)
  const digitLength = numberValue(value.digitLength)
  if (!Number.isSafeInteger(startingSequence) || !Number.isSafeInteger(digitLength)) {
    throw new HttpError(500, "invalid_serial", "The numbering format could not be read.")
  }
  return {
    prefix: text(value.prefix),
    yearFormat: "YYYY",
    startingSequence,
    digitLength,
    formatTemplate: text(value.formatTemplate),
    active: value.active === true,
  }
}

function parseInventoryItem(value: unknown): InventorySerial {
  if (!isRecord(value)) throw new HttpError(500, "invalid_serial", "The serial inventory could not be read.")
  const source = text(value.source)
  const state = text(value.state)
  if ((source !== "generated" && source !== "uploaded") || (state !== "available" && state !== "assigned" && state !== "voided")) {
    throw new HttpError(500, "invalid_serial", "The serial inventory could not be read.")
  }
  return {
    serial: text(value.serial),
    source,
    state,
    batchCode: text(value.batchCode) || null,
    personCode: text(value.personCode) || null,
    personName: text(value.personName) || null,
    applicationCode: text(value.applicationCode) || null,
    reference: text(value.reference) || null,
    assignedAt: text(value.assignedAt) || null,
  }
}

function parseIssued(value: unknown): IssuedSerial {
  if (!isRecord(value) || !text(value.serial) || !text(value.personCode)) {
    throw new HttpError(500, "invalid_serial", "The issued serial numbers could not be read.")
  }
  return {
    serial: text(value.serial),
    personCode: text(value.personCode),
    personName: text(value.personName),
    applicationCode: text(value.applicationCode),
    reference: text(value.reference) || null,
    assignedAt: text(value.assignedAt),
  }
}

function parseCounts(value: unknown): InventoryList["counts"] {
  const counts = isRecord(value) ? value : {}
  return {
    available: Number(counts.available ?? 0) || 0,
    assigned: Number(counts.assigned ?? 0) || 0,
    voided: Number(counts.voided ?? 0) || 0,
  }
}

function parseInventory(value: unknown): InventoryList {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new HttpError(500, "invalid_serial", "The serial inventory could not be read.")
  }
  return {
    items: value.items.map(parseInventoryItem),
    page: Number(value.page ?? 1) || 1,
    pageSize: Number(value.pageSize ?? 20) || 20,
    total: Number(value.total ?? 0) || 0,
    counts: parseCounts(value.counts),
    settings: parseSettings(value.settings),
  }
}

function parseIssuedList(value: unknown): IssuedSerialList {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new HttpError(500, "invalid_serial", "The issued serial numbers could not be read.")
  }
  return {
    items: value.items.map(parseIssued),
    page: Number(value.page ?? 1) || 1,
    pageSize: Number(value.pageSize ?? 20) || 20,
    total: Number(value.total ?? 0) || 0,
  }
}

function parsePreviewRows(value: unknown): SerialPreviewRow[] {
  if (!Array.isArray(value)) throw new HttpError(500, "invalid_serial", "The serial number preview could not be read.")
  return value.map((item) => {
    if (!isRecord(item)) throw new HttpError(500, "invalid_serial", "The serial number preview could not be read.")
    const result = text(item.result)
    if (result !== "ready" && result !== "invalid" && result !== "duplicate" && result !== "already_used") {
      throw new HttpError(500, "invalid_serial", "The serial number preview could not be read.")
    }
    return { serial: text(item.serial), result }
  })
}

function serialsFromFile(input: unknown): { fileName: string; serials: string[] } {
  const parsed = serialFileSchema.parse(input)
  try {
    return { fileName: parsed.fileName, serials: parseSerialFile(parsed.fileName, decodeSerialFile(parsed.contentBase64)) }
  } catch (error) {
    if (error instanceof SerialFileError) throw new HttpError(400, "invalid_serial_file", error.message)
    throw new HttpError(400, "invalid_serial_file", "The serial number file could not be read.")
  }
}

export async function listInventory(
  token: string,
  filters: { state: string; search: string; page: number; pageSize: number },
): Promise<InventoryList> {
  const context = await actor(token)
  if (context.account.role !== "admin" && context.account.role !== "final_verifier") {
    throw new HttpError(403, "forbidden", "You do not have access to the serial inventory.")
  }
  return parseInventory(
    await call(
      await context.client.rpc("list_serial_inventory", {
        state_filter: filters.state,
        search: filters.search,
        page_number: filters.page,
        page_size: filters.pageSize,
      }),
    ),
  )
}

export async function listIssuedSerials(
  token: string,
  filters: { search: string; page: number; pageSize: number },
): Promise<IssuedSerialList> {
  const context = await actor(token)
  if (context.account.role !== "client") {
    throw new HttpError(403, "forbidden", "Issued serial numbers for your applications are listed in your workspace.")
  }
  return parseIssuedList(
    await call(
      await context.client.rpc("list_issued_serials", {
        search: filters.search,
        page_number: filters.page,
        page_size: filters.pageSize,
      }),
    ),
  )
}

export async function saveSerialSettings(token: string, input: unknown, ip: string | null): Promise<SerialSettings | null> {
  const context = await actor(token)
  if (context.account.role !== "admin") throw new HttpError(403, "forbidden", "Only an administrator can change the numbering format.")
  limit(context)
  const parsed = serialSettingsSchema.parse(input)
  return parseSettings(
    await call(
      await context.client.rpc("save_serial_settings", {
        prefix_value: parsed.prefix,
        year_format_value: parsed.yearFormat,
        starting_sequence_value: parsed.startingSequence,
        digit_length_value: parsed.digitLength,
        format_template_value: parsed.formatTemplate,
        active_value: parsed.active,
        request_address: ip,
      }),
    ),
  )
}

export async function generateSerials(token: string, input: unknown, ip: string | null): Promise<{ count: number }> {
  const context = await actor(token)
  if (context.account.role !== "admin") throw new HttpError(403, "forbidden", "Only an administrator can generate serial numbers.")
  limit(context)
  const parsed = generateSerialsSchema.parse(input)
  const data = await call(await context.client.rpc("generate_serial_numbers", { quantity: parsed.count, request_address: ip }))
  return { count: isRecord(data) ? Number(data.count ?? parsed.count) || parsed.count : parsed.count }
}

export async function previewSerialFile(token: string, input: unknown): Promise<SerialPreview> {
  const context = await actor(token)
  if (context.account.role !== "admin") throw new HttpError(403, "forbidden", "Only an administrator can import serial numbers.")
  limit(context)
  const file = serialsFromFile(input)
  const rows = parsePreviewRows(await call(await context.client.rpc("preview_serial_numbers", { candidates: file.serials })))
  return { fileName: file.fileName, rows, canImport: rows.length > 0 && rows.every((row) => row.result === "ready") }
}

export async function importSerialFile(token: string, input: unknown, ip: string | null): Promise<{ imported: number }> {
  const context = await actor(token)
  if (context.account.role !== "admin") throw new HttpError(403, "forbidden", "Only an administrator can import serial numbers.")
  limit(context)
  const file = serialsFromFile(input)
  const preview = parsePreviewRows(await call(await context.client.rpc("preview_serial_numbers", { candidates: file.serials })))
  if (preview.some((row) => row.result !== "ready")) {
    throw new HttpError(400, "invalid_serial_file", "Fix the serial number file before importing it.")
  }
  const data = await call(
    await context.client.rpc("import_serial_numbers", {
      file_name: file.fileName,
      candidates: file.serials,
      request_address: ip,
    }),
  )
  return { imported: isRecord(data) ? Number(data.imported ?? file.serials.length) || file.serials.length : file.serials.length }
}

export async function voidSerial(token: string, input: unknown, ip: string | null): Promise<{ voided: true }> {
  const context = await actor(token)
  if (context.account.role !== "admin") throw new HttpError(403, "forbidden", "Only an administrator can void a serial number.")
  limit(context)
  const parsed = voidSerialSchema.parse(input)
  await call(await context.client.rpc("void_serial_number", { serial_value: parsed.serial, request_address: ip }))
  return { voided: true }
}

export async function listApplicationSerials(token: string, code: string): Promise<IssuedSerial[]> {
  const context = await actor(token)
  const data = await call(await context.client.rpc("application_serials", { application_code: code }))
  if (!Array.isArray(data)) throw new HttpError(500, "invalid_serial", "The issued serial numbers could not be read.")
  return data.map(parseIssued)
}

export async function issueSerials(token: string, code: string, ip: string | null): Promise<ApplicationDetail> {
  const context = await actor(token)
  if (context.account.role !== "final_verifier") {
    throw new HttpError(403, "forbidden", "Only a final verifier can issue serial numbers.")
  }
  limit(context)
  await call(await context.client.rpc("issue_application_serials", { application_code: code, request_address: ip }))
  return getApplication(token, code)
}
