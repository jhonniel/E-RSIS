import { createClient } from "@supabase/supabase-js"
import { getServerEnv } from "./env.ts"

const auth = {
  persistSession: false,
  autoRefreshToken: false,
  detectSessionInUrl: false,
} as const

export function createAnonClient() {
  const env = getServerEnv()
  return createClient(env.url, env.anonKey, { auth })
}

export function createUserClient(accessToken: string) {
  const env = getServerEnv()
  return createClient(env.url, env.anonKey, {
    auth,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  })
}

export function createAdminClient() {
  const env = getServerEnv()
  return createClient(env.url, env.serviceRoleKey, { auth })
}
