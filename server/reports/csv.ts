const formulaPrefix = /^[=+\-@\t\r]/

export function csvCell(value: string): string {
  const safe = formulaPrefix.test(value) ? `'${value}` : value
  if (/[",\n\r]/.test(safe)) return `"${safe.replaceAll("\"", "\"\"")}"`
  return safe
}

export function toCsv(rows: readonly (readonly string[])[]): string {
  return `\uFEFF${rows.map((row) => row.map((value) => csvCell(value)).join(",")).join("\r\n")}\r\n`
}

export function reportFilename(kind: "applications" | "serial-numbers" | "signatures"): string {
  return `${kind}-${new Date().toISOString().slice(0, 10)}.csv`
}
