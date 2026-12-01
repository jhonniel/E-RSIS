import { HttpError } from "../http/errors.ts"

export type ServerEnv = {
  url: string
  anonKey: string
  serviceRoleKey: string
}

function present(value: string | undefined): string {
  return value?.trim() ?? ""
}

export function getServerEnv(): ServerEnv {
  const url = present(process.env.SUPABASE_URL) || present(process.env.VITE_SUPABASE_URL)
  const anonKey = present(process.env.SUPABASE_ANON_KEY) || present(process.env.VITE_SUPABASE_ANON_KEY)
  const serviceRoleKey = present(process.env.SUPABASE_SERVICE_ROLE_KEY)

  if (!url || !anonKey || !serviceRoleKey) {
    throw new HttpError(503, "not_configured", "Authentication is not configured.")
  }

  return { url, anonKey, serviceRoleKey }
}
