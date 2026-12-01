import { afterEach, describe, expect, it } from "vitest"
import { handleApi } from "./app.ts"

const envKeys = [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "VITE_SUPABASE_URL",
  "VITE_SUPABASE_ANON_KEY",
]

const previous = new Map<string, string | undefined>()

function hideSupabaseEnv() {
  for (const key of envKeys) {
    previous.set(key, process.env[key])
    delete process.env[key]
  }
}

afterEach(() => {
  for (const [key, value] of previous) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  previous.clear()
})

describe("handleApi", () => {
  it("answers the health check", async () => {
    const response = await handleApi(new Request("http://localhost/api/v1/health"))
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      data: { service: "e-rsis", status: "ok" },
    })
  })

  it("rejects the wrong method before checking configuration", async () => {
    hideSupabaseEnv()
    const response = await handleApi(new Request("http://localhost/api/v1/auth/login"))
    expect(response.status).toBe(405)
    expect(response.headers.get("Allow")).toBe("POST")
  })

  it("returns not found for an unknown route", async () => {
    const response = await handleApi(new Request("http://localhost/api/v1/missing"))
    expect(response.status).toBe(404)
  })

  it("reports missing configuration for the operations report", async () => {
    hideSupabaseEnv()
    const response = await handleApi(new Request("http://localhost/api/v1/reports/dashboard"))
    expect(response.status).toBe(503)
  })

  it("reports missing configuration for serial numbers", async () => {
    hideSupabaseEnv()
    const response = await handleApi(new Request("http://localhost/api/v1/serial-numbers"))
    expect(response.status).toBe(503)
  })

  it("reports missing configuration for certificates", async () => {
    hideSupabaseEnv()
    const response = await handleApi(new Request("http://localhost/api/v1/certificates"))
    expect(response.status).toBe(503)
  })

  it("reports missing configuration for final review", async () => {
    hideSupabaseEnv()
    const response = await handleApi(new Request("http://localhost/api/v1/final-verifier/applications"))
    expect(response.status).toBe(503)
  })

  it("reports missing configuration for the verifier queue", async () => {
    hideSupabaseEnv()
    const response = await handleApi(new Request("http://localhost/api/v1/verifier/applications"))
    expect(response.status).toBe(503)
  })

  it("reports missing configuration for applications", async () => {
    hideSupabaseEnv()
    const response = await handleApi(new Request("http://localhost/api/v1/applications"))
    expect(response.status).toBe(503)
  })

  it("requires a token once the server is configured", async () => {
    hideSupabaseEnv()
    process.env.SUPABASE_URL = "http://127.0.0.1:54321"
    process.env.SUPABASE_ANON_KEY = "anon-test"
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-test"
    const reads = [
      "/api/v1/users",
      "/api/v1/applications",
      "/api/v1/verifier/applications",
      "/api/v1/final-verifier/applications",
      "/api/v1/certificates",
      "/api/v1/serial-numbers",
      "/api/v1/reports/dashboard",
      "/api/v1/reports/applications/export",
    ]
    for (const path of reads) {
      const response = await handleApi(new Request(`http://localhost${path}`))
      expect(response.status, path).toBe(401)
    }
    const writes = [
      "/api/v1/applications/11111111-1111-4111-8111-111111111111/sign",
      "/api/v1/applications/11111111-1111-4111-8111-111111111111/issue-serial-numbers",
    ]
    for (const path of writes) {
      const response = await handleApi(new Request(`http://localhost${path}`, { method: "POST" }))
      expect(response.status, path).toBe(401)
    }
  })

  it("reports missing configuration for user management", async () => {
    hideSupabaseEnv()
    const response = await handleApi(new Request("http://localhost/api/v1/users"))
    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      error: { code: "not_configured" },
    })
  })
})
