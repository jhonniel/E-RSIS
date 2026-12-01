export const refreshCookieName = "ersis_refresh"
const maxAgeSeconds = 60 * 60 * 24 * 14

export function refreshCookie(token: string, secure: boolean): string {
  return serializeCookie(refreshCookieName, encodeURIComponent(token), secure, maxAgeSeconds)
}

export function clearRefreshCookie(secure: boolean): string {
  return serializeCookie(refreshCookieName, "", secure, 0)
}

export function isSecureRequest(request: Request): boolean {
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim()
  if (forwarded) return forwarded === "https"
  return new URL(request.url).protocol === "https:"
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null
  for (const part of header.split(";")) {
    const [rawKey, ...rawValue] = part.trim().split("=")
    if (rawKey === name) {
      const value = rawValue.join("=")
      return value ? decodeURIComponent(value) : null
    }
  }
  return null
}

function serializeCookie(name: string, value: string, secure: boolean, maxAge: number): string {
  const parts = [`${name}=${value}`, "HttpOnly", "Path=/api/v1/auth", "SameSite=Lax", `Max-Age=${maxAge}`]
  if (secure) parts.push("Secure")
  return parts.join("; ")
}
