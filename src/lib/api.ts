import type { ApiFailure, ApiSuccess } from "../../shared/http.ts"

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

type ApiOptions = {
  method?: string
  body?: unknown
  token?: string | null
  credentials?: RequestCredentials
  signal?: AbortSignal
}

export async function apiRequest<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const headers = new Headers({ Accept: "application/json" })
  if (options.body !== undefined) headers.set("Content-Type", "application/json")
  if (options.token) headers.set("Authorization", `Bearer ${options.token}`)

  const response = await fetch(path, {
    method: options.method ?? (options.body === undefined ? "GET" : "POST"),
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    credentials: options.credentials ?? "same-origin",
    signal: options.signal,
  })

  const payload = (await response.json().catch(() => null)) as ApiSuccess<T> | ApiFailure | null
  if (!response.ok || !payload || payload.ok !== true) {
    const failure = payload && payload.ok === false ? payload.error : null
    throw new ApiError(
      response.status,
      failure?.code ?? "request_failed",
      failure?.message ?? "The request could not be completed.",
    )
  }

  return payload.data
}
