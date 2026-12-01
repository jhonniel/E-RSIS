import { describe, expect, it } from "vitest"
import { clearRefreshCookie, readCookie, refreshCookie } from "./cookies.ts"

describe("refresh cookies", () => {
  it("keeps the refresh token httpOnly and off the public API", () => {
    const header = refreshCookie("token with spaces", false)
    expect(header).toContain("HttpOnly")
    expect(header).toContain("Path=/api/v1/auth")
    expect(header).toContain("SameSite=Lax")
    expect(header.includes("Secure")).toBe(false)
    expect(readCookie(header.split(";")[0] ?? "", "ersis_refresh")).toBe("token with spaces")
  })

  it("adds Secure on https and can clear the cookie", () => {
    expect(refreshCookie("abc", true)).toContain("Secure")
    expect(clearRefreshCookie(true)).toContain("Max-Age=0")
  })
})
