import { describe, expect, it } from "vitest"
import { canAccessPath, homeForRole, roleIds } from "./roles.ts"

describe("role boundaries", () => {
  it("sends each role to its own workspace", () => {
    expect(roleIds).toEqual(["admin", "client", "verifier", "final_verifier"])
    expect(homeForRole("admin")).toBe("/admin")
    expect(homeForRole("final_verifier")).toBe("/final-verifier")
  })

  it("refuses a role the path of another role", () => {
    expect(canAccessPath("client", "/admin/reports")).toBe(false)
    expect(canAccessPath("verifier", "/final-verifier/signatures")).toBe(false)
    expect(canAccessPath("final_verifier", "/client/applications")).toBe(false)
    expect(canAccessPath("admin", "/verifier/queue")).toBe(false)
  })

  it("allows a role its own pages and the password screen", () => {
    expect(canAccessPath("admin", "/admin")).toBe(true)
    expect(canAccessPath("admin", "/admin/reports")).toBe(true)
    expect(canAccessPath("client", "/client/serial-numbers")).toBe(true)
    expect(canAccessPath("verifier", "/account/password")).toBe(true)
    expect(canAccessPath("final_verifier", "/final-verifier/serial-issuance")).toBe(true)
  })
})
