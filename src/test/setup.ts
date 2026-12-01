import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { afterEach, beforeEach, vi } from "vitest"
import { emptyApplicationCounts, emptyFinalCounts, emptyVerifierCounts } from "../../shared/application.ts"
import { emptyOperationsReport } from "../../shared/report.ts"
import { healthBody } from "../../shared/health.ts"

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes("/api/v1/health")) return json(healthBody(), 200)
      if (url.includes("/api/v1/auth/session")) {
        return json({ ok: false, error: { code: "unauthenticated", message: "Sign in required." } }, 401)
      }
      if (url.includes("/api/v1/auth/logout")) return json({ ok: true, data: { signedOut: true } }, 200)
      if (url.includes("/api/v1/users")) {
        return json({ ok: true, data: { items: [], page: 1, pageSize: 20, total: 0 } }, 200)
      }
      if (url.includes("/api/v1/certificates") || url.includes("/signatures")) {
        return json({ ok: true, data: [] }, 200)
      }
      if (url.includes("/api/v1/final-verifier/applications")) {
        return json(
          { ok: true, data: { items: [], page: 1, pageSize: 20, total: 0, counts: emptyFinalCounts() } },
          200,
        )
      }
      if (url.includes("/api/v1/verifier/applications")) {
        return json(
          { ok: true, data: { items: [], page: 1, pageSize: 20, total: 0, counts: emptyVerifierCounts() } },
          200,
        )
      }
      if (url.includes("/api/v1/reports/dashboard")) {
        return json({ ok: true, data: emptyOperationsReport() }, 200)
      }
      if (url.includes("/api/v1/reports/")) {
        return json({ ok: true, data: { items: [], page: 1, pageSize: 20, total: 0 } }, 200)
      }
      if (url.includes("/api/v1/applications/") && url.includes("/serial-numbers")) {
        return json({ ok: true, data: [] }, 200)
      }
      if (url.includes("/api/v1/issued-serials")) {
        return json({ ok: true, data: { items: [], page: 1, pageSize: 20, total: 0 } }, 200)
      }
      if (url.includes("/api/v1/serial-numbers")) {
        return json(
          {
            ok: true,
            data: {
              items: [],
              page: 1,
              pageSize: 20,
              total: 0,
              counts: { available: 0, assigned: 0, voided: 0 },
              settings: null,
            },
          },
          200,
        )
      }
      if (url.includes("/api/v1/applications")) {
        return json(
          { ok: true, data: { items: [], page: 1, pageSize: 20, total: 0, counts: emptyApplicationCounts() } },
          200,
        )
      }
      if (url.includes("/api/v1/application-fields") || url.includes("/api/v1/documents") || url.includes("/api/v1/notifications")) {
        return json({ ok: true, data: [] }, 200)
      }
      return json({ ok: false, error: { code: "not_found", message: "Not found." } }, 404)
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.localStorage.clear()
})
