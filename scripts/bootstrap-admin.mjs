import { readFileSync } from "node:fs"
import { createClient } from "@supabase/supabase-js"

loadEnvFile(".env")

const url = value("SUPABASE_URL") || value("VITE_SUPABASE_URL")
const serviceRoleKey = value("SUPABASE_SERVICE_ROLE_KEY")
const email = value("BOOTSTRAP_ADMIN_EMAIL").toLowerCase()
const password = value("BOOTSTRAP_ADMIN_PASSWORD")

if (!url || !serviceRoleKey || !email || !password) {
  console.error("Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BOOTSTRAP_ADMIN_EMAIL, and BOOTSTRAP_ADMIN_PASSWORD in .env.")
  process.exit(1)
}

if (!isStrongPassword(password)) {
  console.error("BOOTSTRAP_ADMIN_PASSWORD must be at least 12 characters and include a lowercase letter, an uppercase letter, and a number.")
  process.exit(1)
}

const admin = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
})

const userId = await findOrCreateUser(email, password)
const { data: role, error: roleError } = await admin.from("roles").select("id").eq("code", "admin").single()
if (roleError || !role) {
  console.error("The admin role is missing. Apply the database migrations first.")
  process.exit(1)
}

const profile = await admin.from("user_profiles").upsert(
  { user_id: userId, first_name: "System", last_name: "Admin" },
  { onConflict: "user_id" },
)
if (profile.error) {
  console.error("The admin profile could not be saved.")
  process.exit(1)
}

const assignment = await admin.from("user_roles").upsert(
  { user_id: userId, role_id: role.id },
  { onConflict: "user_id" },
)
if (assignment.error) {
  console.error("The admin role could not be assigned.")
  process.exit(1)
}

const account = await admin.from("users").select("code").eq("id", userId).single()
if (account.error || !account.data) {
  console.error("The admin account record could not be read.")
  process.exit(1)
}

console.log(`Admin account is ready. Public code: ${account.data.code}`)
console.log("Sign in and change the temporary password. The password was not printed.")

function loadEnvFile(path) {
  let text = ""
  try {
    text = readFileSync(path, "utf8")
  } catch {
    return
  }
  for (const line of text.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const separator = trimmed.indexOf("=")
    if (separator === -1) continue
    const key = trimmed.slice(0, separator).trim()
    let entry = trimmed.slice(separator + 1).trim()
    if ((entry.startsWith('"') && entry.endsWith('"')) || (entry.startsWith("'") && entry.endsWith("'"))) {
      entry = entry.slice(1, -1)
    }
    if (process.env[key] === undefined) process.env[key] = entry
  }
}

function value(key) {
  return process.env[key]?.trim() ?? ""
}

function isStrongPassword(candidate) {
  return candidate.length >= 12 && /[a-z]/.test(candidate) && /[A-Z]/.test(candidate) && /\d/.test(candidate)
}

async function findOrCreateUser(accountEmail, accountPassword) {
  const created = await admin.auth.admin.createUser({
    email: accountEmail,
    password: accountPassword,
    email_confirm: true,
  })
  if (created.data.user) return created.data.user.id

  const message = created.error?.message.toLowerCase() ?? ""
  if (!message.includes("already") && !message.includes("registered") && !message.includes("exists")) {
    console.error("The admin sign-in could not be created.")
    process.exit(1)
  }

  const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 200 })
  const existing = listed.data.users.find((user) => user.email?.toLowerCase() === accountEmail)
  if (!existing) {
    console.error("An account with that email exists, but it could not be loaded.")
    process.exit(1)
  }
  return existing.id
}
