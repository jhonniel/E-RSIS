import { ZodError } from "zod"
import {
  changePasswordSchema,
  createAccountSchema,
  loginSchema,
  recoveryPasswordSchema,
  updateAccountSchema,
} from "../../shared/account.ts"
import { healthBody } from "../../shared/health.ts"
import { isRoleId } from "../../shared/roles.ts"
import { clearRefreshCookie, isSecureRequest, readCookie, refreshCookie, refreshCookieName } from "../auth/cookies.ts"
import { loginLimiter } from "../auth/rate-limit.ts"
import {
  changePassword,
  completeRecovery,
  createAccount,
  getAccount,
  listAccounts,
  loadAccount,
  refreshAccessToken,
  revokeSession,
  sendPasswordReset,
  setAccountStatus,
  signIn,
  toSessionAccount,
  updateAccount,
} from "../services/accounts.ts"
import {
  confirmDocument,
  createApplication,
  documentDownload,
  getApplication,
  listApplications,
  listDocuments,
  listFields,
  listNotifications,
  markNotificationRead,
  prepareDocument,
  removeDocument,
  removePerson,
  saveField,
  savePerson,
  submitApplication,
} from "../services/applications.ts"
import {
  addComment,
  assignApplication,
  claimApplication,
  forwardApplication,
  listVerifierApplications,
  returnApplication,
  saveFieldChecks,
} from "../services/reviews.ts"
import {
  approveApplication,
  assignFinalApplication,
  claimFinalApplication,
  listFinalApplications,
  returnToClient,
  returnToVerifier,
} from "../services/final-reviews.ts"
import {
  listApplicationSignatures,
  listCertificates,
  listSignatureHistory,
  registerCertificate,
  revokeCertificate,
  signApplication,
  signedDocumentDownload,
  validateCertificate,
  verifyStoredSignature,
} from "../services/signatures.ts"
import {
  generateSerials,
  importSerialFile,
  issueSerials,
  listApplicationSerials,
  listInventory,
  listIssuedSerials,
  previewSerialFile,
  saveSerialSettings,
  voidSerial,
} from "../services/serials.ts"
import {
  applicationReport,
  applicationReportCsv,
  operationsReport,
  serialReport,
  serialReportCsv,
  signatureReport,
  signatureReportCsv,
} from "../services/reports.ts"
import { getServerEnv } from "../supabase/env.ts"
import { HttpError } from "./errors.ts"
import { bearerToken, clientIp, publicOrigin, readJson, readSigningJson } from "./request.ts"
import { csvOk, jsonError, jsonOk } from "./response.ts"

const accountCodePattern = /^\/api\/v1\/users\/([0-9a-f-]{36})$/i
const accountActionPattern = /^\/api\/v1\/users\/([0-9a-f-]{36})\/(activate|deactivate|reset-password)$/i

export async function handleApi(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, "") || "/"

  try {
    if (path === "/api/v1/health") return health(request)
    if (path === "/api/v1/auth/login") return await login(request)
    if (path === "/api/v1/auth/logout") return await logout(request)
    if (path === "/api/v1/auth/session") return await session(request)
    if (path === "/api/v1/auth/me") return await currentUser(request)
    if (path === "/api/v1/auth/password") return await password(request)
    if (path === "/api/v1/users") return await users(request, url)
    const action = path.match(accountActionPattern)
    if (action?.[1] && action[2]) return await userAction(request, action[1], action[2])
    const account = path.match(accountCodePattern)
    if (account?.[1]) return await user(request, account[1])
    if (path === "/api/v1/applications") return await applications(request, url)
    if (path === "/api/v1/documents") return await documents(request)
    if (path === "/api/v1/application-fields") return await fields(request)
    if (path === "/api/v1/notifications") return await notifications(request)
    const notificationRead = path.match(/^\/api\/v1\/notifications\/([0-9a-f-]{36})\/read$/i)
    if (notificationRead?.[1]) return await readNotification(request, notificationRead[1])
    const fieldCode = path.match(/^\/api\/v1\/application-fields\/([0-9a-f-]{36})$/i)
    if (fieldCode?.[1]) return await updateField(request, fieldCode[1])
    const documentContent = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/documents\/([0-9a-f-]{36})\/content$/i)
    if (documentContent?.[1] && documentContent[2]) {
      return await downloadDocument(request, documentContent[1], documentContent[2])
    }
    const documentConfirm = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/documents\/([0-9a-f-]{36})\/confirm$/i)
    if (documentConfirm?.[1] && documentConfirm[2]) {
      return await confirmUploadedDocument(request, documentConfirm[1], documentConfirm[2])
    }
    const documentRemove = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/documents\/([0-9a-f-]{36})\/remove$/i)
    if (documentRemove?.[1] && documentRemove[2]) {
      return await deleteDocument(request, documentRemove[1], documentRemove[2])
    }
    const documentCreate = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/documents$/i)
    if (documentCreate?.[1]) return await uploadDocument(request, documentCreate[1])
    const submit = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/submit$/i)
    if (submit?.[1]) return await submitOwnedApplication(request, submit[1])
    const personRemove = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/persons\/([0-9a-f-]{36})\/remove$/i)
    if (personRemove?.[1] && personRemove[2]) return await deletePerson(request, personRemove[1], personRemove[2])
    const personUpdate = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/persons\/([0-9a-f-]{36})$/i)
    if (personUpdate?.[1] && personUpdate[2]) return await updatePerson(request, personUpdate[1], personUpdate[2])
    const personCreate = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/persons$/i)
    if (personCreate?.[1]) return await addPerson(request, personCreate[1])
    if (path === "/api/v1/verifier/applications") return await verifierApplications(request, url)
    const claim = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/claim$/i)
    if (claim?.[1]) return await claimOwnedApplication(request, claim[1])
    const assign = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/assign$/i)
    if (assign?.[1]) return await assignOwnedApplication(request, assign[1])
    const checks = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/checks$/i)
    if (checks?.[1]) return await reviewChecks(request, checks[1])
    const comments = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/comments$/i)
    if (comments?.[1]) return await reviewComment(request, comments[1])
    const returned = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/return$/i)
    if (returned?.[1]) return await returnOwnedApplication(request, returned[1])
    const forwarded = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/forward$/i)
    if (forwarded?.[1]) return await forwardOwnedApplication(request, forwarded[1])
    if (path === "/api/v1/final-verifier/applications") return await finalApplications(request, url)
    const finalClaim = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/final-claim$/i)
    if (finalClaim?.[1]) return await claimFinalOwnedApplication(request, finalClaim[1])
    const finalAssign = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/final-assign$/i)
    if (finalAssign?.[1]) return await assignFinalOwnedApplication(request, finalAssign[1])
    const finalApprove = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/final-approve$/i)
    if (finalApprove?.[1]) return await approveOwnedApplication(request, finalApprove[1])
    const returnVerifier = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/return-to-verifier$/i)
    if (returnVerifier?.[1]) return await returnApplicationToVerifier(request, returnVerifier[1])
    const returnClient = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/return-to-client$/i)
    if (returnClient?.[1]) return await returnApplicationToClient(request, returnClient[1])
    if (path === "/api/v1/certificates/validate") return await validateOwnedCertificate(request)
    if (path === "/api/v1/certificates/register") return await registerOwnedCertificate(request)
    if (path === "/api/v1/certificates") return await certificates(request)
    const certificateRevoke = path.match(/^\/api\/v1\/certificates\/([0-9a-f-]{36})\/revoke$/i)
    if (certificateRevoke?.[1]) return await revokeOwnedCertificate(request, certificateRevoke[1])
    const signatureVerify = path.match(/^\/api\/v1\/signatures\/([0-9a-f-]{36})\/verify$/i)
    if (signatureVerify?.[1]) return await verifySignature(request, signatureVerify[1])
    if (path === "/api/v1/signatures") return await signatures(request)
    if (path === "/api/v1/serial-numbers/settings") return await serialSettings(request)
    if (path === "/api/v1/serial-numbers/generate") return await serialGenerate(request)
    if (path === "/api/v1/serial-numbers/preview") return await serialPreview(request)
    if (path === "/api/v1/serial-numbers/import") return await serialImport(request)
    if (path === "/api/v1/serial-numbers/void") return await serialVoid(request)
    if (path === "/api/v1/serial-numbers") return await serialNumbers(request, url)
    if (path === "/api/v1/issued-serials") return await issuedSerials(request, url)
    if (path === "/api/v1/reports/dashboard") return await reportDashboard(request)
    if (path === "/api/v1/reports/applications/export") return await reportApplicationsExport(request, url)
    if (path === "/api/v1/reports/applications") return await reportApplications(request, url)
    if (path === "/api/v1/reports/serial-numbers/export") return await reportSerialsExport(request, url)
    if (path === "/api/v1/reports/serial-numbers") return await reportSerials(request, url)
    if (path === "/api/v1/reports/signatures/export") return await reportSignaturesExport(request, url)
    if (path === "/api/v1/reports/signatures") return await reportSignatures(request, url)
    const issueSerial = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/issue-serial-numbers$/i)
    if (issueSerial?.[1]) return await issueApplicationSerials(request, issueSerial[1])
    const applicationSerials = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/serial-numbers$/i)
    if (applicationSerials?.[1]) return await applicationSerialList(request, applicationSerials[1])
    const applicationSign = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/sign$/i)
    if (applicationSign?.[1]) return await signOwnedApplication(request, applicationSign[1])
    const applicationSignatures = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/signatures$/i)
    if (applicationSignatures?.[1]) return await applicationSignatureList(request, applicationSignatures[1])
    const signedContent = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})\/signed-documents\/([0-9a-f-]{36})\/content$/i)
    if (signedContent?.[1] && signedContent[2]) return await downloadSignedDocument(request, signedContent[1], signedContent[2])
    const application = path.match(/^\/api\/v1\/applications\/([0-9a-f-]{36})$/i)
    if (application?.[1]) return await applicationDetail(request, application[1])
    return jsonError(404, "not_found", "Not found.")
  } catch (error) {
    if (error instanceof HttpError) return jsonError(error.status, error.code, error.message)
    if (error instanceof ZodError) {
      return jsonError(400, "invalid_request", error.issues[0]?.message ?? "Check the entered information.")
    }
    console.error("API request failed")
    return jsonError(500, "internal", "The request could not be completed.")
  }
}

function health(request: Request): Response {
  if (request.method !== "GET") return methodNotAllowed("GET")
  const response = Response.json(healthBody())
  response.headers.set("Cache-Control", "no-store")
  return response
}

async function login(request: Request): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  const ip = clientIp(request) ?? "unknown"
  if (!loginLimiter.allow(ip)) {
    return jsonError(429, "rate_limited", "Too many sign-in attempts. Wait a few minutes and try again.")
  }

  const body = loginSchema.parse(await readJson(request))
  const result = await signIn(body.email, body.password)
  return jsonOk(
    {
      accessToken: result.accessToken,
      expiresAt: result.expiresAt,
      user: toSessionAccount(result.account),
    },
    200,
    { "Set-Cookie": refreshCookie(result.refreshToken, isSecureRequest(request)) },
  )
}

async function logout(request: Request): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  const refreshToken = readCookie(request.headers.get("cookie"), refreshCookieName)
  if (refreshToken) await revokeSession(refreshToken)
  return jsonOk({ signedOut: true }, 200, { "Set-Cookie": clearRefreshCookie(isSecureRequest(request)) })
}

async function session(request: Request): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  const refreshToken = readCookie(request.headers.get("cookie"), refreshCookieName)
  if (!refreshToken) return jsonError(401, "unauthenticated", "Sign in required.")
  const result = await refreshAccessToken(refreshToken)
  return jsonOk(
    {
      accessToken: result.accessToken,
      expiresAt: result.expiresAt,
      user: toSessionAccount(result.account),
    },
    200,
    { "Set-Cookie": refreshCookie(result.refreshToken, isSecureRequest(request)) },
  )
}

async function currentUser(request: Request): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  const token = requireToken(request)
  const context = await loadAccount(token)
  return jsonOk({ user: toSessionAccount(context.account) })
}

async function password(request: Request): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  const token = requireToken(request)
  const body = await readJson(request)
  const mode = isRecord(body) ? body.mode : null

  if (mode === "change") {
    const parsed = changePasswordSchema.parse(body)
    const account = await changePassword(token, parsed.currentPassword, parsed.newPassword)
    return jsonOk({ user: toSessionAccount(account) })
  }

  if (mode === "recovery") {
    const parsed = recoveryPasswordSchema.parse(body)
    await completeRecovery(token, parsed.newPassword)
    return jsonOk({ updated: true })
  }

  throw new HttpError(400, "invalid_request", "Choose a password change or a recovery.")
}

async function users(request: Request, url: URL): Promise<Response> {
  getServerEnv()
  if (request.method === "GET") {
    const token = requireToken(request)
    const role = url.searchParams.get("role")?.trim() ?? ""
    const status = url.searchParams.get("status")?.trim() ?? ""
    if (role && !isRoleId(role)) throw new HttpError(400, "invalid_request", "Choose a valid role.")
    if (status && status !== "active" && status !== "inactive") {
      throw new HttpError(400, "invalid_request", "Choose a valid status.")
    }
    const list = await listAccounts(token, {
      search: url.searchParams.get("search")?.trim() ?? "",
      role,
      status,
      page: pageNumber(url.searchParams.get("page")),
      pageSize: pageSize(url.searchParams.get("pageSize")),
    })
    return jsonOk(list)
  }

  if (request.method === "POST") {
    const token = requireToken(request)
    const input = createAccountSchema.parse(await readJson(request))
    const account = await createAccount(token, input, clientIp(request))
    return jsonOk(account, 201)
  }

  return methodNotAllowed("GET, POST")
}

async function user(request: Request, code: string): Promise<Response> {
  getServerEnv()
  const token = requireToken(request)
  if (request.method === "GET") return jsonOk(await getAccount(token, code))
  if (request.method === "PUT") {
    const input = updateAccountSchema.parse(await readJson(request))
    return jsonOk(await updateAccount(token, code, input, clientIp(request)))
  }
  return methodNotAllowed("GET, PUT")
}

async function userAction(request: Request, code: string, action: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  const token = requireToken(request)
  const ip = clientIp(request)
  if (action === "activate") return jsonOk(await setAccountStatus(token, code, "active", ip))
  if (action === "deactivate") return jsonOk(await setAccountStatus(token, code, "inactive", ip))
  await sendPasswordReset(token, code, publicOrigin(request), ip)
  return jsonOk({ sent: true })
}

async function applications(request: Request, url: URL): Promise<Response> {
  getServerEnv()
  const token = requireToken(request)
  if (request.method === "GET") {
    return jsonOk(
      await listApplications(token, {
        search: url.searchParams.get("search")?.trim() ?? "",
        status: url.searchParams.get("status")?.trim() ?? "",
        page: pageNumber(url.searchParams.get("page")),
        pageSize: pageSize(url.searchParams.get("pageSize")),
      }),
    )
  }
  if (request.method === "POST") {
    return jsonOk(await createApplication(token, clientIp(request)), 201)
  }
  return methodNotAllowed("GET, POST")
}

async function applicationDetail(request: Request, code: string): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(await getApplication(requireToken(request), code))
}

async function addPerson(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await savePerson(requireToken(request), code, null, await readJson(request), clientIp(request)), 201)
}

async function updatePerson(request: Request, code: string, personCode: string): Promise<Response> {
  if (request.method !== "PUT") return methodNotAllowed("PUT")
  getServerEnv()
  return jsonOk(await savePerson(requireToken(request), code, personCode, await readJson(request), clientIp(request)))
}

async function deletePerson(request: Request, code: string, personCode: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await removePerson(requireToken(request), code, personCode, clientIp(request)))
}

async function submitOwnedApplication(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await submitApplication(requireToken(request), code, clientIp(request)))
}

async function uploadDocument(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await prepareDocument(requireToken(request), code, await readJson(request)))
}

async function confirmUploadedDocument(request: Request, code: string, documentCode: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await confirmDocument(requireToken(request), code, documentCode, await readJson(request), clientIp(request)))
}

async function deleteDocument(request: Request, code: string, documentCode: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await removeDocument(requireToken(request), code, documentCode, clientIp(request)))
}

async function downloadDocument(request: Request, code: string, documentCode: string): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(await documentDownload(requireToken(request), code, documentCode))
}

async function documents(request: Request): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(await listDocuments(requireToken(request)))
}

async function fields(request: Request): Promise<Response> {
  getServerEnv()
  const token = requireToken(request)
  if (request.method === "GET") return jsonOk(await listFields(token))
  if (request.method === "POST") return jsonOk(await saveField(token, null, await readJson(request), clientIp(request)), 201)
  return methodNotAllowed("GET, POST")
}

async function updateField(request: Request, code: string): Promise<Response> {
  if (request.method !== "PUT") return methodNotAllowed("PUT")
  getServerEnv()
  return jsonOk(await saveField(requireToken(request), code, await readJson(request), clientIp(request)))
}

async function finalApplications(request: Request, url: URL): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(
    await listFinalApplications(requireToken(request), {
      view: url.searchParams.get("view")?.trim() || "queue",
      search: url.searchParams.get("search")?.trim() ?? "",
      page: pageNumber(url.searchParams.get("page")),
      pageSize: pageSize(url.searchParams.get("pageSize")),
    }),
  )
}

async function claimFinalOwnedApplication(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await claimFinalApplication(requireToken(request), code, clientIp(request)))
}

async function assignFinalOwnedApplication(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await assignFinalApplication(requireToken(request), code, await readJson(request), clientIp(request)))
}

async function approveOwnedApplication(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await approveApplication(requireToken(request), code, await readJson(request), clientIp(request)))
}

async function returnApplicationToVerifier(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await returnToVerifier(requireToken(request), code, await readJson(request), clientIp(request)))
}

async function returnApplicationToClient(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await returnToClient(requireToken(request), code, await readJson(request), clientIp(request)))
}

async function verifierApplications(request: Request, url: URL): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(
    await listVerifierApplications(requireToken(request), {
      view: url.searchParams.get("view")?.trim() || "queue",
      search: url.searchParams.get("search")?.trim() ?? "",
      page: pageNumber(url.searchParams.get("page")),
      pageSize: pageSize(url.searchParams.get("pageSize")),
    }),
  )
}

async function claimOwnedApplication(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await claimApplication(requireToken(request), code, clientIp(request)))
}

async function assignOwnedApplication(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await assignApplication(requireToken(request), code, await readJson(request), clientIp(request)))
}

async function reviewChecks(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await saveFieldChecks(requireToken(request), code, await readJson(request), clientIp(request)))
}

async function reviewComment(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await addComment(requireToken(request), code, await readJson(request), clientIp(request)))
}

async function returnOwnedApplication(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await returnApplication(requireToken(request), code, await readJson(request), clientIp(request)))
}

async function forwardOwnedApplication(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await forwardApplication(requireToken(request), code, await readJson(request), clientIp(request)))
}

async function validateOwnedCertificate(request: Request): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await validateCertificate(requireToken(request), await readSigningJson(request)))
}

async function registerOwnedCertificate(request: Request): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await registerCertificate(requireToken(request), await readSigningJson(request), clientIp(request)), 201)
}

async function certificates(request: Request): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(await listCertificates(requireToken(request)))
}

async function revokeOwnedCertificate(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await revokeCertificate(requireToken(request), code, clientIp(request)))
}

async function signatures(request: Request): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(await listSignatureHistory(requireToken(request)))
}

async function verifySignature(request: Request, code: string): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(await verifyStoredSignature(requireToken(request), code, clientIp(request)))
}

async function signOwnedApplication(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await signApplication(requireToken(request), code, await readSigningJson(request), clientIp(request)))
}

async function applicationSignatureList(request: Request, code: string): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(await listApplicationSignatures(requireToken(request), code))
}

async function downloadSignedDocument(request: Request, applicationCode: string, documentCode: string): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(await signedDocumentDownload(requireToken(request), applicationCode, documentCode))
}

async function serialNumbers(request: Request, url: URL): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(
    await listInventory(requireToken(request), {
      state: url.searchParams.get("state")?.trim() ?? "",
      search: url.searchParams.get("search")?.trim() ?? "",
      page: pageNumber(url.searchParams.get("page")),
      pageSize: pageSize(url.searchParams.get("pageSize")),
    }),
  )
}

async function issuedSerials(request: Request, url: URL): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(
    await listIssuedSerials(requireToken(request), {
      search: url.searchParams.get("search")?.trim() ?? "",
      page: pageNumber(url.searchParams.get("page")),
      pageSize: pageSize(url.searchParams.get("pageSize")),
    }),
  )
}

async function serialSettings(request: Request): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await saveSerialSettings(requireToken(request), await readJson(request), clientIp(request)))
}

async function serialGenerate(request: Request): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await generateSerials(requireToken(request), await readJson(request), clientIp(request)), 201)
}

async function serialPreview(request: Request): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await previewSerialFile(requireToken(request), await readSigningJson(request)))
}

async function serialImport(request: Request): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await importSerialFile(requireToken(request), await readSigningJson(request), clientIp(request)), 201)
}

async function serialVoid(request: Request): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await voidSerial(requireToken(request), await readJson(request), clientIp(request)))
}

async function issueApplicationSerials(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await issueSerials(requireToken(request), code, clientIp(request)))
}

async function applicationSerialList(request: Request, code: string): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(await listApplicationSerials(requireToken(request), code))
}

async function reportDashboard(request: Request): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(await operationsReport(requireToken(request)))
}

async function reportApplications(request: Request, url: URL): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(await applicationReport(requireToken(request), applicationFilters(url)))
}

async function reportApplicationsExport(request: Request, url: URL): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  const file = await applicationReportCsv(requireToken(request), applicationFilters(url))
  return csvOk(file.filename, file.body)
}

async function reportSerials(request: Request, url: URL): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(await serialReport(requireToken(request), serialFilters(url)))
}

async function reportSerialsExport(request: Request, url: URL): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  const file = await serialReportCsv(requireToken(request), serialFilters(url))
  return csvOk(file.filename, file.body)
}

async function reportSignatures(request: Request, url: URL): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(await signatureReport(requireToken(request), signatureFilters(url)))
}

async function reportSignaturesExport(request: Request, url: URL): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  const file = await signatureReportCsv(requireToken(request), signatureFilters(url))
  return csvOk(file.filename, file.body)
}

function applicationFilters(url: URL) {
  return { ...reportFilters(url), status: url.searchParams.get("status")?.trim() ?? "" }
}

function serialFilters(url: URL) {
  return {
    ...reportFilters(url),
    state: url.searchParams.get("state")?.trim() ?? "",
    source: url.searchParams.get("source")?.trim() ?? "",
  }
}

function signatureFilters(url: URL) {
  return { ...reportFilters(url), result: url.searchParams.get("result")?.trim() ?? "" }
}

function reportFilters(url: URL) {
  return {
    search: url.searchParams.get("search")?.trim() ?? "",
    from: url.searchParams.get("from")?.trim() ?? "",
    to: url.searchParams.get("to")?.trim() ?? "",
    page: pageNumber(url.searchParams.get("page")),
    pageSize: pageSize(url.searchParams.get("pageSize")),
  }
}

async function notifications(request: Request): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET")
  getServerEnv()
  return jsonOk(await listNotifications(requireToken(request)))
}

async function readNotification(request: Request, code: string): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST")
  getServerEnv()
  return jsonOk(await markNotificationRead(requireToken(request), code))
}

function requireToken(request: Request): string {
  const token = bearerToken(request)
  if (!token) throw new HttpError(401, "unauthenticated", "Sign in required.")
  return token
}

function pageNumber(value: string | null): number {
  const parsed = Number(value ?? "1")
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10_000) {
    throw new HttpError(400, "invalid_request", "Choose a valid page.")
  }
  return parsed
}

function pageSize(value: string | null): number {
  const parsed = Number(value ?? "20")
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
    throw new HttpError(400, "invalid_request", "Choose a valid page size.")
  }
  return parsed
}

function methodNotAllowed(allowed: string): Response {
  return jsonError(405, "method_not_allowed", `Use ${allowed}.`, { Allow: allowed })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
