import { z } from "zod"
import { healthBody } from "../../shared/health.ts"

export const healthSchema = z.object({
  ok: z.literal(true),
  data: z.object({
    service: z.literal("e-rsis"),
    phase: z.literal(1),
    status: z.literal("ok"),
  }),
})

export type HealthResult = z.infer<typeof healthSchema>

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResult> {
  const response = await fetch("/api/v1/health", {
    signal,
    headers: { Accept: "application/json" },
  })

  if (!response.ok) {
    throw new Error("Platform API is unavailable.")
  }

  return healthSchema.parse(await response.json())
}

export { healthBody }
