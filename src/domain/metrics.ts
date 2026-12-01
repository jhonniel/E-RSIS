import {
  applicationStatuses,
  type ApplicationCounts,
  type ApplicationStatus,
  type FinalCounts,
  type VerifierCounts,
} from "../../shared/application.ts"
import type { OperationsReport } from "../../shared/report.ts"

export { applicationStatuses, type ApplicationStatus }

export type ApplicationSnapshot = {
  status: ApplicationStatus
}

export type SerialState = "available" | "assigned"

export type SerialSnapshot = {
  state: SerialState
}

export type ActivitySnapshot = {
  id: string
  summary: string
  at: string
}

export type TimelineEvent = {
  id: string
  label: string
  detail: string
  at: string
}

export type DashboardSnapshot = {
  applications: readonly ApplicationSnapshot[]
  individuals: readonly { id: string }[]
  serials: readonly SerialSnapshot[]
  activities: readonly ActivitySnapshot[]
  timeline: readonly TimelineEvent[]
}

export const emptySnapshot: DashboardSnapshot = {
  applications: [],
  individuals: [],
  serials: [],
  activities: [],
  timeline: [],
}

export type Metric = {
  id: string
  label: string
  value: number
  href: string
}

export type PipelineStage = {
  id: string
  label: string
  value: number
}

export function countStatus(
  applications: readonly ApplicationSnapshot[],
  status: ApplicationStatus,
): number {
  return applications.filter((application) => application.status === status).length
}

function countStatuses(
  applications: readonly ApplicationSnapshot[],
  statuses: readonly ApplicationStatus[],
): number {
  return statuses.reduce((total, status) => total + countStatus(applications, status), 0)
}

export function serialSummary(serials: readonly SerialSnapshot[]) {
  return {
    available: serials.filter((serial) => serial.state === "available").length,
    issued: serials.filter((serial) => serial.state === "assigned").length,
  }
}

const approvedInProgress = [
  "approved",
  "awaiting_signature",
  "signature_completed",
  "awaiting_serial_issuance",
] as const satisfies readonly ApplicationStatus[]

export function adminMetrics(snapshot: DashboardSnapshot): Metric[] {
  const applications = snapshot.applications
  return [
    { id: "total", label: "Total applications", value: applications.length, href: "/admin/applications" },
    { id: "pending", label: "Pending applications", value: countStatus(applications, "submitted"), href: "/admin/applications" },
    { id: "verification", label: "Under verification", value: countStatus(applications, "under_verification"), href: "/admin/applications" },
    { id: "returned", label: "Returned for correction", value: countStatus(applications, "returned_for_correction"), href: "/admin/applications" },
    { id: "final", label: "Awaiting final verification", value: countStatus(applications, "awaiting_final_verification"), href: "/admin/applications" },
    { id: "approved", label: "Approved applications", value: countStatus(applications, "approved"), href: "/admin/applications" },
    { id: "completed", label: "Completed applications", value: countStatus(applications, "completed"), href: "/admin/applications" },
    { id: "individuals", label: "Individuals registered", value: snapshot.individuals.length, href: "/admin/applications" },
  ]
}

export function adminMetricsFromReport(report: OperationsReport): Metric[] {
  const count = (...statuses: readonly ApplicationStatus[]) =>
    statuses.reduce((total, status) => total + report.applications[status], 0)
  return [
    { id: "total", label: "Total applications", value: count(...applicationStatuses), href: "/admin/applications" },
    { id: "pending", label: "Pending applications", value: count("submitted"), href: "/admin/applications" },
    { id: "verification", label: "Under verification", value: count("under_verification"), href: "/admin/applications" },
    { id: "returned", label: "Returned for correction", value: count("returned_for_correction"), href: "/admin/applications" },
    { id: "final", label: "Awaiting final verification", value: count("awaiting_final_verification"), href: "/admin/applications" },
    { id: "approved", label: "Approved applications", value: count("approved"), href: "/admin/applications" },
    { id: "completed", label: "Completed applications", value: count("completed"), href: "/admin/applications" },
    { id: "individuals", label: "Individuals registered", value: report.individuals, href: "/admin/applications" },
  ]
}

export function adminPipelineFromReport(report: OperationsReport): PipelineStage[] {
  const count = (...statuses: readonly ApplicationStatus[]) =>
    statuses.reduce((total, status) => total + report.applications[status], 0)
  return [
    { id: "submitted", label: "Submitted", value: count("submitted") },
    { id: "verification", label: "Verification", value: count("under_verification") },
    { id: "final", label: "Final review", value: count("awaiting_final_verification", "under_final_review") },
    { id: "signature", label: "Signature", value: count("awaiting_signature", "signature_completed") },
    { id: "serial", label: "Serial issuance", value: count("awaiting_serial_issuance") },
    { id: "completed", label: "Completed", value: count("completed") },
  ]
}

export function adminPipeline(snapshot: DashboardSnapshot): PipelineStage[] {
  const applications = snapshot.applications
  return [
    { id: "submitted", label: "Submitted", value: countStatus(applications, "submitted") },
    { id: "verification", label: "Verification", value: countStatus(applications, "under_verification") },
    {
      id: "final",
      label: "Final review",
      value: countStatuses(applications, ["awaiting_final_verification", "under_final_review"]),
    },
    {
      id: "signature",
      label: "Signature",
      value: countStatuses(applications, ["awaiting_signature", "signature_completed"]),
    },
    { id: "serial", label: "Serial issuance", value: countStatus(applications, "awaiting_serial_issuance") },
    { id: "completed", label: "Completed", value: countStatus(applications, "completed") },
  ]
}

export function clientMetrics(snapshot: DashboardSnapshot): Metric[] {
  const applications = snapshot.applications
  return [
    { id: "total", label: "Total applications", value: applications.length, href: "/client/applications" },
    { id: "draft", label: "Draft applications", value: countStatus(applications, "draft"), href: "/client/applications" },
    { id: "submitted", label: "Submitted applications", value: countStatus(applications, "submitted"), href: "/client/applications" },
    { id: "verification", label: "Under verification", value: countStatus(applications, "under_verification"), href: "/client/applications" },
    { id: "returned", label: "Returned applications", value: countStatus(applications, "returned_for_correction"), href: "/client/applications" },
    {
      id: "final",
      label: "Awaiting final verification",
      value: countStatuses(applications, ["awaiting_final_verification", "under_final_review"]),
      href: "/client/applications",
    },
    {
      id: "approved",
      label: "Approved applications",
      value: countStatuses(applications, approvedInProgress),
      href: "/client/applications",
    },
    { id: "completed", label: "Completed applications", value: countStatus(applications, "completed"), href: "/client/applications" },
  ]
}

export function clientMetricsFromCounts(counts: ApplicationCounts): Metric[] {
  const count = (...statuses: readonly ApplicationStatus[]) =>
    statuses.reduce((total, status) => total + counts[status], 0)

  return [
    { id: "total", label: "Total applications", value: count(...applicationStatuses), href: "/client/applications" },
    { id: "draft", label: "Draft applications", value: count("draft"), href: "/client/applications" },
    { id: "submitted", label: "Submitted applications", value: count("submitted"), href: "/client/applications" },
    { id: "verification", label: "Under verification", value: count("under_verification"), href: "/client/applications" },
    { id: "returned", label: "Returned applications", value: count("returned_for_correction"), href: "/client/applications" },
    {
      id: "final",
      label: "Awaiting final verification",
      value: count("awaiting_final_verification", "under_final_review"),
      href: "/client/applications",
    },
    {
      id: "approved",
      label: "Approved applications",
      value: count("approved", "awaiting_signature", "signature_completed", "awaiting_serial_issuance"),
      href: "/client/applications",
    },
    { id: "completed", label: "Completed applications", value: count("completed"), href: "/client/applications" },
  ]
}

export function verifierMetricsFromCounts(counts: VerifierCounts): Metric[] {
  return [
    { id: "awaiting", label: "Awaiting verification", value: counts.queue, href: "/verifier/queue" },
    { id: "review", label: "Under review", value: counts.review, href: "/verifier/under-review" },
    { id: "returned", label: "Returned to clients", value: counts.returned, href: "/verifier/returned" },
    { id: "forwarded", label: "Forwarded", value: counts.forwarded, href: "/verifier/forwarded" },
    { id: "processed", label: "Recently processed", value: counts.history, href: "/verifier/history" },
  ]
}

export function verifierMetrics(snapshot: DashboardSnapshot): Metric[] {
  const applications = snapshot.applications
  return [
    { id: "awaiting", label: "Awaiting verification", value: countStatus(applications, "submitted"), href: "/verifier/queue" },
    { id: "review", label: "Under review", value: countStatus(applications, "under_verification"), href: "/verifier/under-review" },
    { id: "returned", label: "Returned to clients", value: countStatus(applications, "returned_for_correction"), href: "/verifier/returned" },
    { id: "forwarded", label: "Forwarded", value: countStatus(applications, "awaiting_final_verification"), href: "/verifier/forwarded" },
    { id: "processed", label: "Recently processed", value: snapshot.activities.length, href: "/verifier/history" },
  ]
}

export function finalVerifierMetricsFromCounts(counts: FinalCounts): Metric[] {
  return [
    { id: "awaiting", label: "Awaiting final verification", value: counts.queue, href: "/final-verifier/review" },
    { id: "review", label: "Under final review", value: counts.review, href: "/final-verifier/review?view=review" },
    { id: "returned", label: "Returned for correction", value: counts.returned, href: "/final-verifier/returned" },
    { id: "approved", label: "Approved", value: counts.approved, href: "/final-verifier/approved" },
    { id: "signature", label: "Awaiting signature", value: counts.signature, href: "/final-verifier/signatures" },
    { id: "signed", label: "Completed signatures", value: counts.signed, href: "/final-verifier/signatures" },
    { id: "serial", label: "Awaiting serial issuance", value: counts.serial, href: "/final-verifier/serial-issuance" },
  ]
}

export function finalVerifierMetrics(snapshot: DashboardSnapshot): Metric[] {
  const applications = snapshot.applications
  return [
    { id: "awaiting", label: "Awaiting final verification", value: countStatus(applications, "awaiting_final_verification"), href: "/final-verifier/review" },
    { id: "review", label: "Under final review", value: countStatus(applications, "under_final_review"), href: "/final-verifier/review" },
    { id: "returned", label: "Returned for correction", value: countStatus(applications, "returned_for_correction"), href: "/final-verifier/returned" },
    { id: "approved", label: "Approved", value: countStatus(applications, "approved"), href: "/final-verifier/approved" },
    { id: "signature", label: "Awaiting signature", value: countStatus(applications, "awaiting_signature"), href: "/final-verifier/signatures" },
    { id: "signed", label: "Completed signatures", value: countStatus(applications, "signature_completed"), href: "/final-verifier/signatures" },
    { id: "serial", label: "Awaiting serial issuance", value: countStatus(applications, "awaiting_serial_issuance"), href: "/final-verifier/serial-issuance" },
  ]
}
