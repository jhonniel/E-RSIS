import { unzipSync, zipSync } from "fflate"
import { maxImportedSerials, serialPattern } from "../../shared/serial.ts"

export class SerialFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SerialFileError"
  }
}

const headerNames = new Set(["serial", "serial number", "serial_number", "number"])

export function decodeSerialFile(value: string): Buffer {
  const cleaned = value.replace(/\s/g, "")
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) throw new SerialFileError("Choose a .csv or .xlsx file.")
  const bytes = Buffer.from(cleaned, "base64")
  if (bytes.length < 1 || bytes.length > 1_000_000) throw new SerialFileError("The serial number file is too large.")
  return bytes
}

export function parseSerialFile(fileName: string, bytes: Buffer): string[] {
  const lower = fileName.toLowerCase()
  const values = lower.endsWith(".xlsx") ? readXlsx(bytes) : lower.endsWith(".csv") ? readCsv(bytes) : null
  if (!values) throw new SerialFileError("Choose a .csv or .xlsx file.")
  const serials = values.map((value) => value.trim()).filter((value) => value.length > 0)
  if (serials.length === 0) throw new SerialFileError("Add at least one serial number.")
  if (serials.length > maxImportedSerials) throw new SerialFileError("Import 5000 serial numbers or fewer.")
  if (headerNames.has(serials[0]?.toLowerCase() ?? "")) serials.shift()
  if (serials.length === 0) throw new SerialFileError("Add at least one serial number.")
  return serials
}

export function serialShapeIsValid(serial: string): boolean {
  return serialPattern.test(serial)
}

function readCsv(bytes: Buffer): string[] {
  const text = bytes.toString("utf8").replace(/^\uFEFF/, "")
  if (text.includes("\u0000")) throw new SerialFileError("Choose a .csv or .xlsx file.")
  return text.split(/\r?\n/).map((line) => firstCsvField(line))
}

function firstCsvField(line: string): string {
  const trimmed = line.trim()
  if (!trimmed) return ""
  if (trimmed.startsWith("\"")) {
    let value = ""
    for (let index = 1; index < trimmed.length; index += 1) {
      const character = trimmed[index]
      if (character === "\"" && trimmed[index + 1] === "\"") {
        value += "\""
        index += 1
      } else if (character === "\"") return value
      else value += character
    }
    return value
  }
  return trimmed.split(",")[0]?.trim() ?? ""
}

function readXlsx(bytes: Buffer): string[] {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(new Uint8Array(bytes), {
      filter: (file) => file.name.startsWith("xl/") && file.originalSize <= 2_000_000,
    })
  } catch {
    throw new SerialFileError("The spreadsheet could not be read. Use a single-column .xlsx or a .csv file.")
  }
  const total = Object.values(files).reduce((sum, file) => sum + file.length, 0)
  if (total > 2_000_000) throw new SerialFileError("The serial number file is too large.")
  const sheetName = Object.keys(files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort()[0]
  const sheet = sheetName ? files[sheetName] : undefined
  if (!sheet) throw new SerialFileError("The spreadsheet could not be read. Use a single-column .xlsx or a .csv file.")
  const shared = files["xl/sharedStrings.xml"] ? decodeXml(files["xl/sharedStrings.xml"]) : ""
  const strings = sharedStrings(shared)
  return columnValues(decodeXml(sheet), strings)
}

function decodeXml(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes)
}

function sharedStrings(xml: string): string[] {
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((match) =>
    [...(match[1] ?? "").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((part) => xmlText(part[1] ?? "")).join(""),
  )
}

function columnValues(xml: string, strings: string[]): string[] {
  const cells = [...xml.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)]
    .map((match) => ({ attributes: match[1] ?? "", body: match[2] ?? "" }))
    .filter((cell) => /\br="A\d+"/.test(cell.attributes))
    .map((cell) => ({
      row: Number(cell.attributes.match(/\br="A(\d+)"/)?.[1] ?? "0"),
      value: cellValue(cell.attributes, cell.body, strings),
    }))
    .sort((left, right) => left.row - right.row)
  return cells.map((cell) => cell.value)
}

function cellValue(attributes: string, body: string, strings: string[]): string {
  if (/\bt="s"/.test(attributes)) return strings[Number(body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? "-1")] ?? ""
  if (/\bt="inlineStr"/.test(attributes)) {
    return [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((part) => xmlText(part[1] ?? "")).join("")
  }
  const raw = body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? ""
  if (/[eE.]/.test(raw)) throw new SerialFileError("Write serial numbers as text in the spreadsheet.")
  return xmlText(raw)
}

function xmlText(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", "\"")
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&")
    .trim()
}

export function workbookWithSerials(serials: string[]): Buffer {
  const shared = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${serials.length}" uniqueCount="${serials.length}">${serials
    .map((serial) => `<si><t>${serial.replaceAll("&", "&amp;")}</t></si>`)
    .join("")}</sst>`
  const rows = serials
    .map((_serial, index) => `<c r="A${index + 1}" t="s"><v>${index}</v></c>`)
    .map((cell, index) => `<row r="${index + 1}">${cell}</row>`)
    .join("")
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`
  const zipped = zipSync({
    "xl/sharedStrings.xml": new TextEncoder().encode(shared),
    "xl/worksheets/sheet1.xml": new TextEncoder().encode(sheet),
  })
  return Buffer.from(zipped)
}
