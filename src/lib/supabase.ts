import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { env, isSupabaseConfigured } from "./env.ts"

// Sessions stay in memory. Access tokens are not written to localStorage.
// Phase 2 authentication must keep that boundary, using memory or httpOnly cookies.
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(env.supabaseUrl as string, env.supabaseAnonKey as string, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    })
  : null
