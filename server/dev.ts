import type { IncomingMessage, ServerResponse } from "node:http"
import { handleApi } from "./http/app.ts"

export async function handleNodeRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const host = request.headers.host ?? "localhost"
  const url = new URL(request.url ?? "/", `http://${host}`)
  const method = request.method ?? "GET"
  const headers = new Headers()

  for (const [key, value] of Object.entries(request.headers)) {
    if (typeof value === "string") headers.set(key, value)
    else if (Array.isArray(value)) headers.set(key, value.join(", "))
  }

  let body: Uint8Array | undefined
  if (method !== "GET" && method !== "HEAD") {
    const chunks: Buffer[] = []
    for await (const chunk of request) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }
    const combined = Buffer.concat(chunks)
    if (combined.length > 0) body = combined
  }

  const webResponse = await handleApi(new Request(url, { method, headers, body }))
  response.statusCode = webResponse.status
  webResponse.headers.forEach((value, key) => {
    if (key.toLowerCase() === "set-cookie") return
    response.setHeader(key, value)
  })
  const cookies = webResponse.headers.getSetCookie()
  if (cookies.length > 0) response.setHeader("set-cookie", cookies)
  response.end(Buffer.from(await webResponse.arrayBuffer()))
}
