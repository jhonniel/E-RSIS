import { describe, expect, it } from "vitest"
import { reportFilename, toCsv } from "./csv.ts"

describe("report csv", () => {
  it("quotes special characters and neutralizes formula cells", () => {
    const csv = toCsv([
      ["Name", "Note"],
      ["Ana", "=1+1"],
      ["Bo,b", "say \"hi\""],
    ])
    expect(csv.startsWith("\uFEFF")).toBe(true)
    expect(csv).toContain("Ana,'=1+1")
    expect(csv).toContain("\"Bo,b\",\"say \"\"hi\"\"\"")
  })

  it("names the file with the report kind and a day", () => {
    expect(reportFilename("applications")).toMatch(/^applications-\d{4}-\d{2}-\d{2}\.csv$/)
  })
})
