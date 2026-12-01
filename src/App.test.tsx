import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"
import { AppProviders } from "@/app/providers.tsx"
import { AppRoutes } from "@/app/routes.tsx"
import { healthBody } from "../shared/health.ts"
import type { SessionAccount } from "../shared/account.ts"

const admin: SessionAccount = {
  code: "11111111-1111-4111-8111-111111111111",
  email: "admin@example.com",
  role: "admin",
  firstName: "Elena",
  lastName: "Cruz",
  mustChangePassword: false,
}

const client: SessionAccount = {
  ...admin,
  code: "22222222-2222-4222-8222-222222222222",
  email: "client@example.com",
  role: "client",
  firstName: "Amina",
  lastName: "Santos",
}

function renderAt(path: string, session: SessionAccount | null = null) {
  return render(
    <AppProviders session={session}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  )
}

describe("authentication", () => {
  it("asks an anonymous visitor to sign in", async () => {
    renderAt("/admin")
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument()
    expect(screen.getByText(/public registration is closed/i)).toBeInTheDocument()
  })

  it("opens the signed-in role home", async () => {
    renderAt("/", admin)
    expect(await screen.findByRole("heading", { name: "Operations" })).toBeInTheDocument()
    expect(screen.getByText("Elena Cruz")).toBeInTheDocument()
  })

  it("keeps another role out of the admin workspace", async () => {
    renderAt("/admin", client)
    expect(await screen.findByRole("heading", { name: "This workspace is not available" })).toBeInTheDocument()
  })

  it("requires a temporary password to be changed first", async () => {
    renderAt("/admin", { ...admin, mustChangePassword: true })
    expect(await screen.findByRole("heading", { name: "Change your password" })).toBeInTheDocument()
    expect(screen.getByText(/temporary password/i)).toBeInTheDocument()
  })

  it("signs in through the API and opens the admin workspace", async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        const payload = (body: unknown, status = 200) =>
          new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
        if (url.includes("/api/v1/auth/session")) {
          return payload({ ok: false, error: { code: "unauthenticated", message: "Sign in required." } }, 401)
        }
        if (url.includes("/api/v1/auth/login")) {
          return payload({ ok: true, data: { accessToken: "memory-token", expiresAt: null, user: admin } })
        }
        if (url.includes("/api/v1/health")) return payload(healthBody())
        return payload({ ok: false, error: { code: "not_found", message: "Not found." } }, 404)
      }),
    )

    render(
      <AppProviders>
        <MemoryRouter initialEntries={["/login"]}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    )

    await user.type(await screen.findByLabelText("Email"), "admin@example.com")
    await user.type(screen.getByLabelText("Password"), "TemporaryPass1")
    await user.click(screen.getByRole("button", { name: "Sign in" }))
    expect(await screen.findByRole("heading", { name: "Operations" })).toBeInTheDocument()
  })
})

describe("workspaces", () => {
  it("renders the client dashboard", async () => {
    renderAt("/client", client)
    expect(await screen.findByRole("heading", { name: "Overview" })).toBeInTheDocument()
    expect(screen.getByText("Draft applications")).toBeInTheDocument()
    expect(await screen.findByText("No applications yet. Start a draft when you are ready.")).toBeInTheDocument()
  })

  it("opens the client application registry and draft start", async () => {
    const user = userEvent.setup()
    renderAt("/client", client)
    await user.click(await screen.findByRole("link", { name: "Applications" }))
    expect(await screen.findByRole("heading", { name: "Applications" })).toBeInTheDocument()
    expect(screen.getByText("No applications yet")).toBeInTheDocument()
    await user.click(screen.getAllByRole("link", { name: "New application" })[0]!)
    expect(await screen.findByRole("heading", { name: "New application" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Start draft" })).toBeInTheDocument()
  })

  it("renders the verifier dashboard", async () => {
    renderAt("/verifier", { ...client, role: "verifier" })
    expect(await screen.findByRole("heading", { name: "Verification" })).toBeInTheDocument()
    expect(screen.getByText("Awaiting verification")).toBeInTheDocument()
    expect(await screen.findByText(/Queue is clear/)).toBeInTheDocument()
  })

  it("opens the verifier queue", async () => {
    const user = userEvent.setup()
    renderAt("/verifier", { ...client, role: "verifier" })
    await user.click(await screen.findByRole("link", { name: "Queue" }))
    expect(await screen.findByRole("heading", { name: "Queue" })).toBeInTheDocument()
    expect(screen.getByText("Queue is clear")).toBeInTheDocument()
  })

  it("renders the final verifier dashboard", async () => {
    renderAt("/final-verifier", { ...client, role: "final_verifier" })
    expect(await screen.findByRole("heading", { name: "Final review" })).toBeInTheDocument()
    expect(screen.getByText("Awaiting signature")).toBeInTheDocument()
    expect(screen.getByText("Awaiting serial issuance")).toBeInTheDocument()
    expect(await screen.findByText("Nothing is waiting for final review.")).toBeInTheDocument()
  })

  it("opens the final review queue", async () => {
    const user = userEvent.setup()
    renderAt("/final-verifier", { ...client, role: "final_verifier" })
    await user.click(await screen.findByRole("link", { name: "Final review" }))
    expect(await screen.findByText("Nothing waiting for final review")).toBeInTheDocument()
  })

  it("opens certificates and the empty user registry", async () => {
    const user = userEvent.setup()
    renderAt("/admin", admin)

    await user.click(await screen.findByRole("link", { name: "Certificates" }))
    expect(screen.getByRole("heading", { name: "Certificates" })).toBeInTheDocument()
    expect(screen.getByText(/private keys and passwords are never stored/i)).toBeInTheDocument()

    await user.click(screen.getByRole("link", { name: "Users" }))
    expect(await screen.findByRole("heading", { name: "Users" })).toBeInTheDocument()
    expect(await screen.findByText("No accounts yet")).toBeInTheDocument()
  })

  it("signs out back to the login screen", async () => {
    const user = userEvent.setup()
    renderAt("/admin", admin)
    await user.click(await screen.findByRole("button", { name: "Sign out" }))
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument()
  })
})
