import { PDFDocument, StandardFonts, rgb } from "pdf-lib"

export type OfficialPerson = {
  sequence: number
  name: string
  details: { label: string; value: string }[]
}

export type OfficialDocument = {
  organizationName: string
  reference: string
  documentDate: string
  approvedAt: string
  approver: string
  signerName: string
  serialLine?: string
  persons: OfficialPerson[]
}

export async function buildOfficialPdf(input: OfficialDocument): Promise<{ pdf: PDFDocument; widgetRect: number[] }> {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  let page = pdf.addPage()
  let cursor = page.getHeight() - 54
  const left = 50
  const width = 92

  const draw = (text: string, size: number, face: typeof font, gap = 16) => {
    for (const line of wrap(text, width)) {
      if (cursor < 180) {
        page = pdf.addPage()
        cursor = page.getHeight() - 54
      }
      page.drawText(line, { x: left, y: cursor, size, font: face, color: rgb(0.08, 0.13, 0.2) })
      cursor -= gap
    }
  }

  draw(input.organizationName || "E-RSIS", 16, bold, 22)
  draw("Official application record", 12, bold, 18)
  draw(`Reference: ${input.reference}`, 11, font)
  draw(`Document date: ${input.documentDate}`, 11, font)
  draw(input.serialLine ?? "Serial number: Pending issuance", 11, font, 18)
  draw(`Approved by: ${input.approver}`, 11, font)
  draw(`Approval date: ${input.approvedAt}`, 11, font, 18)
  draw("Individuals", 12, bold, 18)
  if (input.persons.length === 0) draw("No individuals were recorded.", 11, font)
  for (const person of input.persons) {
    draw(`${person.sequence}. ${person.name}`, 11, bold, 16)
    for (const detail of person.details) draw(`${detail.label}: ${detail.value}`, 10, font, 14)
    cursor -= 6
  }
  if (cursor < 210) {
    page = pdf.addPage()
    cursor = page.getHeight() - 54
  }
  draw("Digital signature", 12, bold, 18)
  draw(`Digitally signed by ${input.signerName}.`, 11, font)
  draw(
    "The signature covers this PDF. A matching result shows the bytes were signed by the private key for the certificate. It does not by itself show that a trust authority accredited that certificate.",
    10,
    font,
    14,
  )
  const widgetRect = [left, cursor - 78, left + 260, cursor - 12]
  return { pdf, widgetRect }
}

function wrap(text: string, width: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ")
  const lines: string[] = []
  let current = ""
  for (const word of words.length > 0 ? words : [""]) {
    const next = current ? `${current} ${word}` : word
    if (next.length > width && current) {
      lines.push(current)
      current = word
    } else {
      current = next
    }
  }
  if (current) lines.push(current)
  return lines.length > 0 ? lines : [""]
}
