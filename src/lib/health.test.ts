import { describe, expect, it } from "vitest"
import { healthBody } from "../../shared/health.ts"
import { healthSchema } from "./health.ts"

describe("healthSchema", () => {
  it("accepts the platform health payload", () => {
    expect(healthSchema.parse(healthBody())).toEqual(healthBody())
  })
})
