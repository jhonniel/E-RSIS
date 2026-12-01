import { healthBody } from "../../shared/health.ts"

export function GET() {
  return Response.json(healthBody(), {
    headers: {
      "Cache-Control": "no-store",
    },
  })
}
