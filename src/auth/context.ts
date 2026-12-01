import { createContext } from "react"
import type { SessionAccount } from "../../shared/account.ts"

export type AuthContextValue = {
  status: "loading" | "anonymous" | "authenticated"
  user: SessionAccount | null
  accessToken: string | null
  signIn: (email: string, password: string) => Promise<SessionAccount>
  signOut: () => Promise<void>
  applyUser: (user: SessionAccount) => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)
