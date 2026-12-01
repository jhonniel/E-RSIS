import { zipSync } from "fflate"
import { describe, expect, it } from "vitest"
import { parseSerialFile, SerialFileError, workbookWithSerials } from "./parse.ts"

describe("serial file parser", () => {
  it("keeps csv order and skips a header", () => {
    const csv = Buffer.from("serial number\n\"ERS-2026-000001\"\nERS-2026-000002\n", "utf8")
    expect(parseSerialFile("batch.csv", csv)).toEqual(["ERS-2026-000001", "ERS-2026-000002"])
  })

  it("keeps repeated values for the database to reject", () => {
    const csv = Buffer.from("ERS-2026-000001\nERS-2026-000001\n", "utf8")
    expect(parseSerialFile("batch.csv", csv)).toEqual(["ERS-2026-000001", "ERS-2026-000001"])
  })

  it("rejects an empty file", () => {
    expect(() => parseSerialFile("batch.csv", Buffer.from("serial\n", "utf8"))).toThrow(SerialFileError)
  })

  it("reads the first column of an xlsx workbook in row order", () => {
    const serials = parseSerialFile("batch.xlsx", workbookWithSerials(["ERS-2026-000010", "ERS-2026-000011"]))
    expect(serials).toEqual(["ERS-2026-000010", "ERS-2026-000011"])
  })

  it("rejects a spreadsheet number that is not stored as text", () => {
    const sheet = `<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="A1"><v>1.2E+5</v></c></row></sheetData></worksheet>`
    const bytes = Buffer.from(zipSync({ "xl/worksheets/sheet1.xml": new TextEncoder().encode(sheet) }))
    expect(() => parseSerialFile("batch.xlsx", bytes)).toThrow(/Write serial numbers as text/)
  })
})
