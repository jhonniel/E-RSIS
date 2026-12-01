import { describe, expect, it } from "vitest"
import { emptyOperationsReport } from "../../shared/report.ts"
import {
  adminMetrics,
  adminMetricsFromReport,
  applicationStatuses,
  clientMetrics,
  emptySnapshot,
  finalVerifierMetrics,
  serialSummary,
  verifierMetrics,
} from "./metrics.ts"

const populated = {
  ...emptySnapshot,
  applications: applicationStatuses.map((status) => ({ status })),
  individuals: [{ id: "person-1" }, { id: "person-2" }],
  serials: [{ state: "available" as const }, { state: "assigned" as const }, { state: "available" as const }],
  activities: [{ id: "activity-1", summary: "Forwarded an application", at: "2026-12-01T00:00:00.000Z" }],
}

describe("dashboard metrics", () => {
  it("counts an empty registry as zero", () => {
    expect(adminMetrics(emptySnapshot).map((metric) => metric.value)).toEqual([0, 0, 0, 0, 0, 0, 0, 0])
    expect(clientMetrics(emptySnapshot).every((metric) => metric.value === 0)).toBe(true)
    expect(verifierMetrics(emptySnapshot).every((metric) => metric.value === 0)).toBe(true)
    expect(finalVerifierMetrics(emptySnapshot).every((metric) => metric.value === 0)).toBe(true)
  })

  it("partitions every application into the client status cards", () => {
    const metrics = clientMetrics(populated)
    const total = metrics.find((metric) => metric.id === "total")
    const rest = metrics
      .filter((metric) => metric.id !== "total")
      .reduce((sum, metric) => sum + metric.value, 0)

    expect(total?.value).toBe(applicationStatuses.length)
    expect(rest).toBe(applicationStatuses.length)
  })

  it("reads admin totals from an operations report", () => {
    const report = emptyOperationsReport()
    report.applications.submitted = 2
    report.individuals = 4
    const metrics = adminMetricsFromReport(report)
    expect(metrics.find((metric) => metric.id === "total")?.value).toBe(2)
    expect(metrics.find((metric) => metric.id === "pending")?.value).toBe(2)
    expect(metrics.find((metric) => metric.id === "individuals")?.value).toBe(4)
  })

  it("counts admin totals without collapsing distinct stages", () => {
    const metrics = adminMetrics(populated)
    expect(metrics.find((metric) => metric.id === "total")?.value).toBe(applicationStatuses.length)
    expect(metrics.find((metric) => metric.id === "pending")?.value).toBe(1)
    expect(metrics.find((metric) => metric.id === "individuals")?.value).toBe(2)
    expect(metrics.find((metric) => metric.id === "final")?.value).toBe(1)
  })

  it("keeps verifier and final verifier queues separate", () => {
    expect(verifierMetrics(populated).find((metric) => metric.id === "forwarded")?.value).toBe(1)
    expect(verifierMetrics(populated).find((metric) => metric.id === "processed")?.value).toBe(1)
    expect(finalVerifierMetrics(populated).find((metric) => metric.id === "signed")?.value).toBe(1)
    expect(finalVerifierMetrics(populated).find((metric) => metric.id === "serial")?.value).toBe(1)
  })
})

describe("serialSummary", () => {
  it("separates available and assigned numbers", () => {
    expect(serialSummary(populated.serials)).toEqual({ available: 2, issued: 1 })
  })

  it("does not invent inventory", () => {
    expect(serialSummary([])).toEqual({ available: 0, issued: 0 })
  })
})
