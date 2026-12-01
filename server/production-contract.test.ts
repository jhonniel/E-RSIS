import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const root = process.cwd()
const migrationDir = path.join(root, "supabase/migrations")
const migrations = readdirSync(migrationDir)
  .filter((name) => name.endsWith(".sql"))
  .map((name) => readFileSync(path.join(migrationDir, name), "utf8"))
const sql = migrations.join("\n")
const api = readFileSync(path.join(root, "api/v1/[...path].ts"), "utf8")
const vercel = readFileSync(path.join(root, "vercel.json"), "utf8")
const example = readFileSync(path.join(root, ".env.example"), "utf8")

function roleClause(role: string): string {
  const start = sql.indexOf(`roles.code = '${role}'`)
  const next = sql.indexOf("or (roles.code", start + 1)
  return sql.slice(start, next === -1 ? start + 800 : next)
}

function functionBody(name: string): string {
  const start = sql.indexOf(`function public.${name}`)
  expect(start).toBeGreaterThan(-1)
  return sql.slice(start, sql.indexOf("$$;", start))
}

describe("production security contract", () => {
  it("forces row level security on every public table", () => {
    const tables = [...sql.matchAll(/create table (?:if not exists )?public\.([a-z_]+)/g)].map((match) => match[1] ?? "")
    expect(tables.length).toBeGreaterThan(20)
    for (const table of tables) {
      expect(sql).toContain(`alter table public.${table} enable row level security`)
      expect(sql).toContain(`alter table public.${table} force row level security`)
    }
  })

  it("allows authenticated users to select, and not to write tables directly", () => {
    const lines = sql.split("\n")
    expect(lines.some((line) => /grant select on all tables in schema public to authenticated/i.test(line))).toBe(true)
    expect(lines.some((line) => /^\s*for (insert|delete|all)\b/i.test(line) || /^\s*for update to\b/i.test(line))).toBe(false)
    expect(lines.some((line) => /grant (insert|update|delete|all) /i.test(line))).toBe(false)
  })

  it("keeps privileged actions on the role that owns them", () => {
    const admin = roleClause("admin")
    const client = roleClause("client")
    const verifier = roleClause("verifier")
    const finalVerifier = roleClause("final_verifier")
    expect(admin).toContain("'reports.read'")
    expect(admin).toContain("'serials.manage'")
    expect(admin).not.toContain("'serials.issue'")
    expect(admin).not.toContain("'signatures.sign'")
    expect(client).toContain("'applications.create'")
    expect(client).not.toContain("'applications.review'")
    expect(verifier).toContain("'applications.review'")
    expect(verifier).not.toContain("'serials.issue'")
    expect(verifier).not.toContain("'signatures.sign'")
    expect(finalVerifier).toContain("'signatures.sign'")
    expect(finalVerifier).toContain("'serials.issue'")
    expect(finalVerifier).not.toContain("'serials.manage'")
    expect(finalVerifier).not.toContain("'reports.read'")
  })

  it("moves an application through review, signature, and serial issuance", () => {
    expect(functionBody("submit_application")).toContain("'submitted'")
    expect(functionBody("forward_application")).toContain("'awaiting_final_verification'")
    expect(functionBody("final_approve_application")).toContain("'awaiting_signature'")
    expect(functionBody("record_signed_document")).toContain("'awaiting_serial_issuance'")
    expect(functionBody("issue_application_serials")).toContain("'completed'")
    expect(functionBody("issue_application_serials")).toContain("'awaiting_signature'")
  })

  it("locks a serial before assignment and never reuses it", () => {
    const issue = functionBody("issue_application_serials")
    expect(issue.toLowerCase()).toContain("for update")
    expect(issue.toLowerCase()).not.toContain("skip locked")
    expect(sql).toContain("serial text not null unique")
    expect(sql).toContain("person_id uuid not null unique")
    expect(sql).toContain("before update or delete on public.serial_number_assignments")
    expect(functionBody("void_serial_number")).toContain("'voided'")
    expect(functionBody("void_serial_number").toLowerCase()).not.toContain("delete from")
  })

  it("keeps the signed-document bucket private", () => {
    const storage = readFileSync(path.join(migrationDir, "20261201210000_production_storage.sql"), "utf8")
    expect(storage).toContain("'signed-documents'")
    expect(storage).toContain("public = false")
    expect(storage.toLowerCase()).not.toContain("grant")
  })

  it("runs the API on Node.js and keeps the service role off the client", () => {
    expect(api).toContain('export const runtime = "nodejs"')
    expect(api).toContain("export const maxDuration = 60")
    expect(api).not.toContain("edge")
    expect(vercel).toContain("X-Frame-Options")
    expect(vercel).toContain("/((?!api/).*)")
    expect(example).not.toMatch(/VITE_.*SERVICE_ROLE/)
    expect(example).not.toContain("eyJ")
  })
})
