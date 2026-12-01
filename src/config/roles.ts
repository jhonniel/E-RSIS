import { roleIds, roleLabels, rolePaths, type RoleId } from "../../shared/roles.ts"

export type { RoleId }
export { roleIds }

export type RoleDefinition = {
  id: RoleId
  label: string
  path: string
  workspace: string
  summary: string
}

const workspaces: Record<RoleId, string> = {
  admin: "Administration",
  client: "Client",
  verifier: "Verification",
  final_verifier: "Final verification",
}

const summaries: Record<RoleId, string> = {
  admin: "Manage users, applications, serial numbers, certificates, and platform activity.",
  client: "Prepare applications, upload documents, and track each record through issuance.",
  verifier: "Review submitted applications, request corrections, and forward complete records.",
  final_verifier: "Complete the final review, authorize signatures, and release serial numbers.",
}

export const roles: readonly RoleDefinition[] = roleIds.map((id) => ({
  id,
  label: roleLabels[id],
  path: rolePaths[id],
  workspace: workspaces[id],
  summary: summaries[id],
}))

export function roleById(id: RoleId): RoleDefinition {
  const role = roles.find((item) => item.id === id)
  if (!role) {
    throw new Error(`Unknown role: ${id}`)
  }
  return role
}
