import { QueryClient } from "@tanstack/react-query"

export function createAppQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: import.meta.env.MODE === "test" ? false : 1,
        refetchOnWindowFocus: false,
        staleTime: 30_000,
      },
    },
  })
}
