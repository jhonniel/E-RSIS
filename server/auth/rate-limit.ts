type Bucket = {
  timestamps: number[]
}

export function createRateLimiter(limit: number, windowMs: number) {
  const buckets = new Map<string, Bucket>()

  return {
    allow(key: string, now = Date.now()): boolean {
      const current = buckets.get(key)
      const fresh = (current?.timestamps ?? []).filter((timestamp) => now - timestamp < windowMs)
      if (fresh.length >= limit) {
        buckets.set(key, { timestamps: fresh })
        return false
      }
      fresh.push(now)
      buckets.set(key, { timestamps: fresh })
      return true
    },
  }
}

export const loginLimiter = createRateLimiter(8, 10 * 60 * 1000)
