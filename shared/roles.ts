export const roleIds = ["admin", "client", "verifier", "final_verifier"] as const

export type RoleId = (typeof roleIds)[number]

export const roleLabels: Record<RoleId, string> = {
  admin: "Admin",
  client: "Client",
  verifier: "Verifier",
  final_verifier: "Final Verifier",
}

export const rolePaths: Record<RoleId, string> = {
  admin: "/admin",
  client: "/client",
  verifier: "/verifier",
  final_verifier: "/final-verifier",
}

export function isRoleId(value: string): value is RoleId {
  return roleIds.some((role) => role === value)
}

export function homeForRole(role: RoleId): string {
  return rolePaths[role]
}

export function canAccessPath(role: RoleId, pathname: string): boolean {
  if (pathname === "/account/password") return true
  const home = homeForRole(role)
  return pathname === home || pathname.startsWith(`${home}/`)
}
