import { describe, expect, it } from "vitest"
import { readPublicEnv } from "./env.ts"

describe("readPublicEnv", () => {
  it("treats blank client settings as not configured", () => {
    expect(readPublicEnv({})).toEqual({
      supabaseUrl: null,
      supabaseAnonKey: null,
    })
  })

  it("accepts a local Supabase URL and anon key", () => {
    expect(
      readPublicEnv({
        url: "http://127.0.0.1:54321",
        anonKey: "public-anon-key",
      }),
    ).toEqual({
      supabaseUrl: "http://127.0.0.1:54321",
      supabaseAnonKey: "public-anon-key",
    })
  })

  it("rejects a URL that is not absolute", () => {
    expect(() => readPublicEnv({ url: "localhost:54321", anonKey: "public-anon-key" })).toThrow()
  })
})
