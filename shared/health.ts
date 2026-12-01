export const serviceName = "e-rsis" as const

export type HealthData = {
  service: typeof serviceName
  phase: 1
  status: "ok"
}

export type HealthResponse = {
  ok: true
  data: HealthData
}

export function healthBody(): HealthResponse {
  return {
    ok: true,
    data: {
      service: serviceName,
      phase: 1,
      status: "ok",
    },
  }
}
