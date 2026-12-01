import { z } from "zod"

export const serialPattern = /^[A-Za-z0-9][A-Za-z0-9-]{2,39}$/
export const serialStates = ["available", "assigned", "voided"] as const
export type SerialState = (typeof serialStates)[number]
export const maxGeneratedSerials = 500
export const maxImportedSerials = 5000

export type SerialSettings = {
  prefix: string
  yearFormat: "YYYY"
  startingSequence: number
  digitLength: number
  formatTemplate: string
  active: boolean
}

export type InventorySerial = {
  serial: string
  source: "generated" | "uploaded"
  state: SerialState
  batchCode: string | null
  personCode: string | null
  personName: string | null
  applicationCode: string | null
  reference: string | null
  assignedAt: string | null
}

export type InventoryList = {
  items: InventorySerial[]
  page: number
  pageSize: number
  total: number
  counts: { available: number; assigned: number; voided: number }
  settings: SerialSettings | null
}

export type IssuedSerial = {
  serial: string
  personCode: string
  personName: string
  applicationCode: string
  reference: string | null
  assignedAt: string
}

export type IssuedSerialList = {
  items: IssuedSerial[]
  page: number
  pageSize: number
  total: number
}

export type SerialPreviewRow = {
  serial: string
  result: "ready" | "invalid" | "duplicate" | "already_used"
}

export type SerialPreview = {
  fileName: string
  rows: SerialPreviewRow[]
  canImport: boolean
}

export function emptySerialCounts(): InventoryList["counts"] {
  return { available: 0, assigned: 0, voided: 0 }
}

const templatePattern = /^(?:\{prefix\}|\{year\}|\{sequence\}|-)+$/

export const serialSettingsSchema = z
  .object({
    prefix: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9]{0,11}$/, "Use a prefix such as ERS."),
    yearFormat: z.literal("YYYY", { error: "Use a four-digit year." }),
    startingSequence: z.number().int().positive("Enter a starting sequence.").max(999_999_999_999),
    digitLength: z.number().int().min(1, "Use at least 1 digit.").max(12, "Use 12 digits or fewer."),
    formatTemplate: z
      .string()
      .trim()
      .regex(templatePattern, "Use {prefix}, {year}, and {sequence}.")
      .refine((value) => ["{prefix}", "{year}", "{sequence}"].every((token) => value.split(token).length === 2), "Use each format token once."),
    active: z.boolean(),
  })
  .refine((value) => String(value.startingSequence).length <= value.digitLength, {
    path: ["startingSequence"],
    message: "The starting sequence does not fit the digit length.",
  })

export const generateSerialsSchema = z.object({
  count: z.number().int().min(1, "Generate at least one serial number.").max(maxGeneratedSerials, "Generate 500 serial numbers or fewer."),
})

export const voidSerialSchema = z.object({
  serial: z.string().trim().regex(serialPattern, "Choose a valid serial number."),
})

export const serialFileSchema = z.object({
  fileName: z.string().trim().regex(/\.(csv|xlsx)$/i, "Choose a .csv or .xlsx file.").max(180, "Choose a .csv or .xlsx file."),
  contentBase64: z.string().trim().min(1, "Choose a .csv or .xlsx file.").max(1_400_000, "The serial number file is too large."),
})
