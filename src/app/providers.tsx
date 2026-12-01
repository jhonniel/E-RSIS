import { QueryClientProvider, type QueryClient } from "@tanstack/react-query"
import { useState, type ReactNode } from "react"
import { AuthProvider, type AuthMode } from "@/auth/AuthProvider.tsx"
import { createAppQueryClient } from "@/lib/query-client.ts"
import type { SessionAccount } from "../../shared/account.ts"

type AppProvidersProps = {
  children: ReactNode
  client?: QueryClient
  session?: SessionAccount | null
}

export function AppProviders({ children, client, session }: AppProvidersProps) {
  const [queryClient] = useState(() => client ?? createAppQueryClient())
  const mode: AuthMode = session === undefined ? { kind: "remote" } : { kind: "provided", user: session }

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider mode={mode}>{children}</AuthProvider>
    </QueryClientProvider>
  )
}
