import { HttpError } from "./errors.ts"

export async function readSigningJson(request: Request): Promise<unknown> {
  return readJsonLimited(request, 2_000_000)
}

export async function readJson(request: Request): Promise<unknown> {
  return readJsonLimited(request, 100_000)
}

async function readJsonLimited(request: Request, limit: number): Promise<unknown> {
  const length = Number(request.headers.get("content-length") ?? "0")
  if (Number.isFinite(length) && length > limit) {
    throw new HttpError(413, "payload_too_large", "The request is too large.")
  }

  const text = await request.text()
  if (text.length > limit) {
    throw new HttpError(413, "payload_too_large", "The request is too large.")
  }
  if (!text) return {}

  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new HttpError(400, "invalid_json", "The request body must be JSON.")
  }
}

export function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization")
  if (!header) return null
  const [scheme, token] = header.split(" ")
  if (scheme?.toLowerCase() !== "bearer" || !token) return null
  return token
}

export function clientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? ""
  const real = request.headers.get("x-real-ip")?.trim() ?? ""
  const candidate = forwarded || real
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(candidate)) return candidate
  if (/^[0-9a-f:]+$/i.test(candidate) && candidate.includes(":")) return candidate
  return null
}

export function publicOrigin(request: Request): string {
  const configured = process.env.APP_ORIGIN?.trim()
  if (configured) return configured.replace(/\/$/, "")
  const url = new URL(request.url)
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim()
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host")
  if (host) return `${proto || url.protocol.replace(":", "")}://${host}`
  return url.origin
}
