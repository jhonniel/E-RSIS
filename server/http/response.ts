import { failureBody, successBody } from "../../shared/http.ts"

export function jsonOk<T>(data: T, status = 200, extraHeaders?: Record<string, string>): Response {
  const response = Response.json(successBody(data), { status })
  response.headers.set("Cache-Control", "no-store")
  applyHeaders(response, extraHeaders)
  return response
}

export function jsonError(status: number, code: string, message: string, extraHeaders?: Record<string, string>): Response {
  const response = Response.json(failureBody(code, message), { status })
  response.headers.set("Cache-Control", "no-store")
  applyHeaders(response, extraHeaders)
  return response
}

export function csvOk(filename: string, body: string): Response {
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}

function applyHeaders(response: Response, extraHeaders?: Record<string, string>) {
  if (!extraHeaders) return
  const headers = new Headers(extraHeaders)
  headers.forEach((value, key) => {
    response.headers.append(key, value)
  })
}
