import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { applicationStatuses } from "../src/domain/metrics.ts"
import { roleIds } from "../shared/roles.ts"

const schema = readFileSync(path.join(process.cwd(), "supabase/migrations/20261201140000_schema.sql"), "utf8")
const policies = readFileSync(path.join(process.cwd(), "supabase/migrations/20261201141000_rls.sql"), "utf8")
const applications = readFileSync(path.join(process.cwd(), "supabase/migrations/20261201150000_client_applications.sql"), "utf8")
const verifier = readFileSync(path.join(process.cwd(), "supabase/migrations/20261201160000_verifier_review.sql"), "utf8")
const finalReview = readFileSync(path.join(process.cwd(), "supabase/migrations/20261201170000_final_verification.sql"), "utf8")
const signing = readFileSync(path.join(process.cwd(), "supabase/migrations/20261201180000_signatures.sql"), "utf8")
const serials = readFileSync(path.join(process.cwd(), "supabase/migrations/20261201190000_serial_numbers.sql"), "utf8")
const reports = readFileSync(path.join(process.cwd(), "supabase/migrations/20261201200000_reports.sql"), "utf8")

describe("schema contract", () => {
  it("stores every application status and role used by the interface", () => {
    for (const status of applicationStatuses) {
      expect(schema).toContain(`'${status}'`)
    }
    for (const role of roleIds) {
      expect(schema).toContain(`'${role}'`)
    }
  })

  it("keeps signing and certificate registration with the final verifier", () => {
    const adminGrants = schema.slice(schema.indexOf("roles.code = 'admin'"), schema.indexOf("roles.code = 'client'"))
    expect(schema).toContain("'signatures.sign'")
    expect(schema).toContain("'certificates.register'")
    expect(adminGrants).not.toContain("'signatures.sign'")
    expect(adminGrants).not.toContain("'certificates.register'")
  })

  it("does not store private keys or passwords in application tables", () => {
    expect(schema.toLowerCase()).not.toContain("private_key")
    expect(schema.toLowerCase()).not.toContain("certificate_password")
    expect(schema.toLowerCase()).not.toContain("p12")
  })

  it("keeps client submission behind an audited database function", () => {
    expect(applications).toContain("create_application")
    expect(applications).toContain("submit_application")
    expect(applications).toContain("E-RSIS-")
    expect(applications).toContain("returned_for_correction")
    expect(applications).not.toContain("p12")
  })

  it("keeps verifier decisions behind audited database functions", () => {
    expect(verifier).toContain("claim_application")
    expect(verifier).toContain("return_application")
    expect(verifier).toContain("forward_application")
    expect(verifier).toContain("awaiting_final_verification")
    expect(verifier).not.toContain("final-approve")
    expect(verifier).not.toContain("p12")
  })

  it("records final approval without creating a signature", () => {
    expect(finalReview).toContain("final_approve_application")
    expect(finalReview).toContain("return_to_verifier")
    expect(finalReview).toContain("return_to_client")
    expect(finalReview).toContain("awaiting_signature")
    expect(finalReview).not.toContain("digital_signatures")
    expect(finalReview).not.toContain("p12")
  })

  it("records a signature without storing the PKCS#12 file", () => {
    expect(signing).toContain("record_signed_document")
    expect(signing).toContain("awaiting_serial_issuance")
    expect(signing).toContain("to service_role")
    expect(signing.toLowerCase()).not.toContain("private_key")
    expect(signing.toLowerCase()).not.toContain("certificate_password")
    const recordGrant = signing
      .split("\n")
      .find((line) => line.includes("grant execute on function public.record_signed_document"))
    expect(recordGrant).toContain("service_role")
    expect(recordGrant).not.toContain("authenticated")
  })

  it("issues serial numbers without deleting assignments", () => {
    expect(serials).toContain("issue_application_serials")
    expect(serials).toContain("for update")
    expect(serials).toContain("sort_key")
    expect(serials.toLowerCase()).not.toContain("delete from public.serial_number_assignments")
    expect(serials.toLowerCase()).not.toContain("delete from public.serial_number_inventory")
  })

  it("reads reports without changing historical records", () => {
    expect(reports).toContain("report_dashboard")
    expect(reports).toContain("reports.read")
    expect(reports.toLowerCase()).not.toContain("delete from")
    expect(reports.toLowerCase()).not.toContain("update public.audit_logs")
  })

  it("locks password clearance to the service role", () => {
    expect(policies).toContain("mark_password_changed")
    expect(policies).toContain("service_role")
    expect(policies).toContain("current_account")
  })
})
