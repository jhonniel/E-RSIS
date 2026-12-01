import type { SupabaseClient } from "@supabase/supabase-js"
import {
  activitySummary,
  createAccountSchema,
  updateAccountSchema,
  type Account,
  type AccountDetail,
  type AccountList,
  type CreateAccountInput,
  type SessionAccount,
  type UpdateAccountInput,
} from "../../shared/account.ts"
import { isRoleId } from "../../shared/roles.ts"
import { HttpError, raiseToHttp } from "../http/errors.ts"
import { createAdminClient, createAnonClient, createUserClient } from "../supabase/clients.ts"

type UserContext = {
  token: string
  client: SupabaseClient
  authUserId: string
  account: Account
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function text(value: unknown): string {
  return typeof value === "string" ? value : ""
}

export function parseAccount(value: unknown): Account {
  const role = isRecord(value) ? text(value.role) : ""
  if (!isRecord(value) || !isRoleId(role)) {
    throw new HttpError(500, "invalid_account", "The account record could not be read.")
  }

  return {
    code: text(value.code),
    email: text(value.email),
    role,
    status: value.status === "inactive" ? "inactive" : "active",
    firstName: text(value.firstName),
    middleName: text(value.middleName),
    lastName: text(value.lastName),
    suffix: text(value.suffix),
    phone: text(value.phone),
    mustChangePassword: value.mustChangePassword === true,
    createdAt: text(value.createdAt),
  }
}

export function toSessionAccount(account: Account): SessionAccount {
  return {
    code: account.code,
    email: account.email,
    role: account.role,
    firstName: account.firstName,
    lastName: account.lastName,
    mustChangePassword: account.mustChangePassword,
  }
}

async function rpcResult(result: { data: unknown; error: { message: string } | null }): Promise<unknown> {
  if (result.error) throw raiseToHttp(result.error)
  return result.data
}

export async function loadAccount(token: string): Promise<UserContext> {
  const client = createUserClient(token)
  const userResult = await client.auth.getUser(token)
  if (userResult.error || !userResult.data.user) {
    throw new HttpError(401, "unauthenticated", "Sign in required.")
  }

  const accountResult = await client.rpc("current_account")
  if (accountResult.error) throw raiseToHttp(accountResult.error)
  if (!isRecord(accountResult.data) || !isRoleId(text(accountResult.data.role))) {
    throw new HttpError(403, "no_role", "This account is not assigned to a workspace.")
  }

  const account = parseAccount(accountResult.data)
  if (account.status !== "active") {
    throw new HttpError(403, "inactive", "This account is inactive.")
  }

  return { token, client, authUserId: userResult.data.user.id, account }
}

export async function requireAdmin(token: string, options?: { allowPasswordChange?: boolean }): Promise<UserContext> {
  const context = await loadAccount(token)
  if (context.account.mustChangePassword && !options?.allowPasswordChange) {
    throw new HttpError(403, "password_change_required", "Change the temporary password before continuing.")
  }
  if (context.account.role !== "admin") {
    throw new HttpError(403, "forbidden", "You do not have access to user management.")
  }
  return context
}

export async function signIn(email: string, password: string): Promise<{
  accessToken: string
  expiresAt: number | null
  refreshToken: string
  account: Account
}> {
  const anon = createAnonClient()
  const signedIn = await anon.auth.signInWithPassword({ email, password })
  if (signedIn.error || !signedIn.data.session) {
    throw new HttpError(401, "invalid_credentials", "The email or password is incorrect.")
  }

  const context = await loadAccount(signedIn.data.session.access_token)
  return {
    accessToken: signedIn.data.session.access_token,
    expiresAt: signedIn.data.session.expires_at ?? null,
    refreshToken: signedIn.data.session.refresh_token,
    account: context.account,
  }
}

export async function refreshAccessToken(refreshToken: string): Promise<{
  accessToken: string
  expiresAt: number | null
  refreshToken: string
  account: Account
}> {
  const anon = createAnonClient()
  const refreshed = await anon.auth.refreshSession({ refresh_token: refreshToken })
  if (refreshed.error || !refreshed.data.session) {
    throw new HttpError(401, "unauthenticated", "Sign in required.")
  }

  const context = await loadAccount(refreshed.data.session.access_token)
  return {
    accessToken: refreshed.data.session.access_token,
    expiresAt: refreshed.data.session.expires_at ?? null,
    refreshToken: refreshed.data.session.refresh_token,
    account: context.account,
  }
}

export async function revokeSession(refreshToken: string | null): Promise<void> {
  if (!refreshToken) return
  const anon = createAnonClient()
  const refreshed = await anon.auth.refreshSession({ refresh_token: refreshToken })
  const accessToken = refreshed.data.session?.access_token
  if (!accessToken) return
  const client = createUserClient(accessToken)
  await client.auth.signOut({ scope: "global" })
}

export async function changePassword(token: string, currentPassword: string, newPassword: string): Promise<Account> {
  const context = await loadAccount(token)
  const anon = createAnonClient()
  const confirmed = await anon.auth.signInWithPassword({
    email: context.account.email,
    password: currentPassword,
  })
  if (confirmed.error) {
    throw new HttpError(401, "invalid_credentials", "The current password is incorrect.")
  }

  const updated = await context.client.auth.updateUser({ password: newPassword })
  if (updated.error) {
    throw new HttpError(400, "password_not_changed", "The password could not be changed.")
  }

  const admin = createAdminClient()
  const marked = await admin.rpc("mark_password_changed", { target_id: context.authUserId })
  if (marked.error) throw raiseToHttp(marked.error)
  const refreshed = await loadAccount(token)
  return refreshed.account
}

export async function completeRecovery(token: string, newPassword: string): Promise<void> {
  const context = await loadAccount(token)
  const updated = await context.client.auth.updateUser({ password: newPassword })
  if (updated.error) {
    throw new HttpError(400, "password_not_changed", "The password could not be changed.")
  }
  const admin = createAdminClient()
  const marked = await admin.rpc("mark_password_changed", { target_id: context.authUserId })
  if (marked.error) throw raiseToHttp(marked.error)
}

export async function listAccounts(
  token: string,
  filters: { search: string; role: string; status: string; page: number; pageSize: number },
): Promise<AccountList> {
  const context = await requireAdmin(token)
  const data = await rpcResult(
    await context.client.rpc("list_accounts", {
      search: filters.search,
      role_filter: filters.role,
      status_filter: filters.status,
      page_number: filters.page,
      page_size: filters.pageSize,
    }),
  )
  if (!isRecord(data) || !Array.isArray(data.items)) {
    throw new HttpError(500, "invalid_account", "The account list could not be read.")
  }
  return {
    items: data.items.map((item) => parseAccount(item)),
    page: typeof data.page === "number" ? data.page : filters.page,
    pageSize: typeof data.pageSize === "number" ? data.pageSize : filters.pageSize,
    total: typeof data.total === "number" ? data.total : Number(data.total) || 0,
  }
}

export async function getAccount(token: string, code: string): Promise<AccountDetail> {
  const context = await requireAdmin(token)
  const data = await rpcResult(await context.client.rpc("get_account", { target_code: code }))
  if (data === null) throw new HttpError(404, "not_found", "Account not found.")
  if (!isRecord(data) || !isRecord(data.account)) {
    throw new HttpError(404, "not_found", "Account not found.")
  }
  const activity = Array.isArray(data.activity) ? data.activity : []
  return {
    account: parseAccount(data.account),
    activity: activity.map((entry) => {
      const record = isRecord(entry) ? entry : {}
      const action = text(record.action)
      return {
        action,
        summary: activitySummary(action),
        actor: text(record.actor) || "System",
        at: text(record.at),
      }
    }),
  }
}

export async function createAccount(token: string, input: CreateAccountInput, ip: string | null): Promise<Account> {
  const context = await requireAdmin(token)
  const parsed = createAccountSchema.parse(input)
  const admin = createAdminClient()
  const created = await admin.auth.admin.createUser({
    email: parsed.email,
    password: parsed.password,
    email_confirm: true,
  })

  if (created.error || !created.data.user) {
    const message = created.error?.message.toLowerCase() ?? ""
    if (message.includes("already") || message.includes("registered") || message.includes("exists")) {
      throw new HttpError(409, "email_taken", "An account with this email already exists.")
    }
    throw new HttpError(400, "account_not_saved", "The account could not be created.")
  }

  const provisioned = await context.client.rpc("provision_account", {
    target_id: created.data.user.id,
    first_name: parsed.firstName,
    middle_name: parsed.middleName,
    last_name: parsed.lastName,
    suffix: parsed.suffix,
    phone: parsed.phone,
    role_code: parsed.role,
    request_address: ip,
  })

  if (provisioned.error || typeof provisioned.data !== "string") {
    await admin.auth.admin.deleteUser(created.data.user.id)
    if (provisioned.error) throw raiseToHttp(provisioned.error)
    throw new HttpError(400, "account_not_saved", "The account could not be created.")
  }

  const detail = await getAccount(token, provisioned.data)
  return detail.account
}

export async function updateAccount(
  token: string,
  code: string,
  input: UpdateAccountInput,
  ip: string | null,
): Promise<Account> {
  const context = await requireAdmin(token)
  const parsed = updateAccountSchema.parse(input)
  const before = await getAccount(token, code)
  const authId = await rpcResult(await context.client.rpc("account_auth_id", { target_code: code }))
  if (typeof authId !== "string") throw new HttpError(404, "not_found", "Account not found.")

  const updated = await context.client.rpc("update_account", {
    target_code: code,
    first_name: parsed.firstName,
    middle_name: parsed.middleName,
    last_name: parsed.lastName,
    suffix: parsed.suffix,
    phone: parsed.phone,
    role_code: parsed.role,
    next_status: parsed.status,
    next_email: parsed.email,
    request_address: ip,
  })
  if (updated.error) throw raiseToHttp(updated.error)

  const admin = createAdminClient()
  let emailChanged = false
  try {
    if (before.account.email !== parsed.email) {
      const emailResult = await admin.auth.admin.updateUserById(authId, {
        email: parsed.email,
        email_confirm: true,
      })
      if (emailResult.error) throw new HttpError(400, "email_not_changed", "The email address could not be changed.")
      emailChanged = true
    }

    if (before.account.status !== parsed.status) {
      const banResult = await admin.auth.admin.updateUserById(authId, {
        ban_duration: parsed.status === "inactive" ? "876000h" : "none",
      })
      if (banResult.error) throw new HttpError(400, "status_not_changed", "The account status could not be changed.")
    }
  } catch (error) {
    if (emailChanged) {
      await admin.auth.admin.updateUserById(authId, {
        email: before.account.email,
        email_confirm: true,
      })
    }
    await context.client.rpc("update_account", {
      target_code: code,
      first_name: before.account.firstName,
      middle_name: before.account.middleName,
      last_name: before.account.lastName,
      suffix: before.account.suffix,
      phone: before.account.phone,
      role_code: before.account.role,
      next_status: before.account.status,
      next_email: before.account.email,
      request_address: ip,
    })
    throw error
  }

  const detail = await getAccount(token, code)
  return detail.account
}

export async function sendPasswordReset(token: string, code: string, origin: string, ip: string | null): Promise<void> {
  const context = await requireAdmin(token)
  const detail = await getAccount(token, code)
  const anon = createAnonClient()
  const reset = await anon.auth.resetPasswordForEmail(detail.account.email, {
    redirectTo: `${origin}/reset-password`,
  })
  if (reset.error) {
    throw new HttpError(400, "reset_not_sent", "The recovery email could not be sent.")
  }
  const recorded = await context.client.rpc("record_account_event", {
    target_code: code,
    event_action: "user.password_reset",
    request_address: ip,
  })
  if (recorded.error) throw raiseToHttp(recorded.error)
}

export async function setAccountStatus(
  token: string,
  code: string,
  status: "active" | "inactive",
  ip: string | null,
): Promise<Account> {
  const detail = await getAccount(token, code)
  return updateAccount(
    token,
    code,
    {
      firstName: detail.account.firstName,
      middleName: detail.account.middleName,
      lastName: detail.account.lastName,
      suffix: detail.account.suffix,
      phone: detail.account.phone,
      email: detail.account.email,
      role: detail.account.role,
      status,
    },
    ip,
  )
}
