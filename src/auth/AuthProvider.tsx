import { useEffect, useMemo, useState, type ReactNode } from "react"
import type { AuthResult, SessionAccount } from "../../shared/account.ts"
import { AuthContext, type AuthContextValue } from "@/auth/context.ts"
import { apiRequest } from "@/lib/api.ts"

export type AuthMode = { kind: "remote" } | { kind: "provided"; user: SessionAccount | null }

type AuthProviderProps = {
  mode: AuthMode
  children: ReactNode
}

export function AuthProvider({ mode, children }: AuthProviderProps) {
  const provided = mode.kind === "provided"
  const [user, setUser] = useState<SessionAccount | null>(provided ? mode.user : null)
  const [status, setStatus] = useState<AuthContextValue["status"]>(
    provided ? (mode.user ? "authenticated" : "anonymous") : "loading",
  )
  const [accessToken, setAccessToken] = useState<string | null>(provided && mode.user ? "test-token" : null)

  useEffect(() => {
    if (mode.kind !== "remote") return
    let cancelled = false

    void apiRequest<AuthResult>("/api/v1/auth/session", { credentials: "include" })
      .then((result) => {
        if (cancelled) return
        setAccessToken(result.accessToken)
        setUser(result.user)
        setStatus("authenticated")
      })
      .catch(() => {
        if (cancelled) return
        setAccessToken(null)
        setUser(null)
        setStatus("anonymous")
      })

    return () => {
      cancelled = true
    }
  }, [mode.kind])

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      accessToken,
      async signIn(email, password) {
        const result = await apiRequest<AuthResult>("/api/v1/auth/login", {
          method: "POST",
          body: { email, password },
          credentials: "include",
        })
        setAccessToken(result.accessToken)
        setUser(result.user)
        setStatus("authenticated")
        return result.user
      },
      async signOut() {
        try {
          if (mode.kind === "remote") {
            await apiRequest("/api/v1/auth/logout", { method: "POST", credentials: "include" })
          }
        } finally {
          setAccessToken(null)
          setUser(null)
          setStatus("anonymous")
        }
      },
      applyUser(next) {
        setUser(next)
        setStatus("authenticated")
      },
    }),
    [accessToken, mode.kind, status, user],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
