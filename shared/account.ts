import { z } from "zod"
import { emailSchema, passwordSchema } from "./password.ts"
import { roleIds, type RoleId } from "./roles.ts"

export const accountStatuses = ["active", "inactive"] as const

export type AccountStatus = (typeof accountStatuses)[number]

export type Account = {
  code: string
  email: string
  role: RoleId
  status: AccountStatus
  firstName: string
  middleName: string
  lastName: string
  suffix: string
  phone: string
  mustChangePassword: boolean
  createdAt: string
}

export type AccountActivity = {
  action: string
  summary: string
  actor: string
  at: string
}

export type AccountList = {
  items: Account[]
  page: number
  pageSize: number
  total: number
}

export type AccountDetail = {
  account: Account
  activity: AccountActivity[]
}

export type SessionAccount = {
  code: string
  email: string
  role: RoleId
  firstName: string
  lastName: string
  mustChangePassword: boolean
}

export type AuthResult = {
  accessToken: string
  expiresAt: number | null
  user: SessionAccount
}

const activitySummaries: Record<string, string> = {
  "user.provision": "Account created",
  "user.update": "Account updated",
  "user.password_reset": "Password reset requested",
  "user.password_changed": "Password changed",
}

export function activitySummary(action: string): string {
  return activitySummaries[action] ?? "Account activity recorded"
}

export function accountName(account: {
  firstName: string
  middleName?: string
  lastName: string
  suffix?: string
}): string {
  return [account.firstName, account.middleName, account.lastName, account.suffix].filter(Boolean).join(" ")
}

const requiredName = z.string().trim().min(1, "Enter a name.").max(80, "Use 80 characters or fewer.")
const optionalText = z.string().trim().max(80, "Use 80 characters or fewer.")

export const createAccountSchema = z.object({
  firstName: requiredName,
  middleName: optionalText,
  lastName: requiredName,
  suffix: optionalText,
  phone: z.string().trim().max(30, "Use 30 characters or fewer."),
  email: emailSchema,
  role: z.enum(roleIds),
  password: passwordSchema,
})

export const updateAccountSchema = z.object({
  firstName: requiredName,
  middleName: optionalText,
  lastName: requiredName,
  suffix: optionalText,
  phone: z.string().trim().max(30, "Use 30 characters or fewer."),
  email: emailSchema,
  role: z.enum(roleIds),
  status: z.enum(accountStatuses),
})

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter the password."),
})

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter the current password."),
    newPassword: passwordSchema,
    confirmPassword: z.string().min(1, "Confirm the new password."),
  })
  .refine((value) => value.newPassword === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords do not match.",
  })

export const recoveryPasswordSchema = z
  .object({
    newPassword: passwordSchema,
    confirmPassword: z.string().min(1, "Confirm the new password."),
  })
  .refine((value) => value.newPassword === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords do not match.",
  })

export type CreateAccountInput = z.infer<typeof createAccountSchema>
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>
export type LoginInput = z.infer<typeof loginSchema>
