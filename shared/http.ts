export type ApiSuccess<T> = {
  ok: true
  data: T
}

export type ApiFailure = {
  ok: false
  error: {
    code: string
    message: string
  }
}

export function successBody<T>(data: T): ApiSuccess<T> {
  return { ok: true, data }
}

export function failureBody(code: string, message: string): ApiFailure {
  return { ok: false, error: { code, message } }
}
