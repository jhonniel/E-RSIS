import { z } from "zod"

const httpUrl = z.url().refine((value) => {
  const url = new URL(value)
  return url.protocol === "http:" || url.protocol === "https:"
}, "Enter an absolute http or https URL.")

const envSchema = z.object({
  VITE_SUPABASE_URL: z.union([z.literal(""), httpUrl]),
  VITE_SUPABASE_ANON_KEY: z.string(),
})

export type PublicEnv = {
  supabaseUrl: string | null
  supabaseAnonKey: string | null
}

export function readPublicEnv(input: { url?: string; anonKey?: string }): PublicEnv {
  const parsed = envSchema.parse({
    VITE_SUPABASE_URL: input.url ?? "",
    VITE_SUPABASE_ANON_KEY: input.anonKey ?? "",
  })

  return {
    supabaseUrl: parsed.VITE_SUPABASE_URL === "" ? null : parsed.VITE_SUPABASE_URL,
    supabaseAnonKey: parsed.VITE_SUPABASE_ANON_KEY === "" ? null : parsed.VITE_SUPABASE_ANON_KEY,
  }
}

export const env = readPublicEnv({
  url: import.meta.env.VITE_SUPABASE_URL,
  anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY,
})

export const isSupabaseConfigured = env.supabaseUrl !== null && env.supabaseAnonKey !== null
