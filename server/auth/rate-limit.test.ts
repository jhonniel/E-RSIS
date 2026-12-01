import { describe, expect, it } from "vitest"
import { createRateLimiter } from "./rate-limit.ts"

describe("createRateLimiter", () => {
  it("blocks the request that exceeds the window", () => {
    const limiter = createRateLimiter(2, 1_000)
    expect(limiter.allow("ip", 0)).toBe(true)
    expect(limiter.allow("ip", 100)).toBe(true)
    expect(limiter.allow("ip", 200)).toBe(false)
    expect(limiter.allow("ip", 1_200)).toBe(true)
  })
})
