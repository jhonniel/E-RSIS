import { describe, expect, it } from "vitest"
import { personSchema, safeFileName } from "./application.ts"
import { applicationStatuses as domainStatuses } from "../src/domain/metrics.ts"
import { applicationStatuses } from "./application.ts"

describe("application contracts", () => {
  it("keeps the status list used by the dashboards", () => {
    expect(applicationStatuses).toEqual(domainStatuses)
  })

  it("accepts a complete individual and rejects a future birth date", () => {
    expect(
      personSchema.safeParse({
        firstName: "Juan",
        middleName: "",
        lastName: "Dela Cruz",
        suffix: "",
        dateOfBirth: "1990-01-02",
        placeOfBirth: "Manila",
        sex: "Male",
        civilStatus: "Single",
        nationality: "Filipino",
        address: "1 Rizal Street",
        contactNumber: "09170000000",
        email: "juan@example.com",
        fieldValues: [],
      }).success,
    ).toBe(true)
    expect(personSchema.safeParse({ firstName: "", lastName: "Dela Cruz", fieldValues: [] }).success).toBe(false)
    expect(
      personSchema.safeParse({
        firstName: "Juan",
        middleName: "",
        lastName: "Dela Cruz",
        suffix: "",
        dateOfBirth: "2999-01-01",
        placeOfBirth: "",
        sex: "",
        civilStatus: "",
        nationality: "",
        address: "",
        contactNumber: "",
        email: "",
        fieldValues: [],
      }).success,
    ).toBe(false)
  })

  it("keeps document names inside the private bucket path", () => {
    expect(safeFileName("../../id card.PDF", "application/pdf")).toBe("id-card.PDF")
    expect(safeFileName("photo.png", "image/jpeg")).toBeNull()
    expect(safeFileName("notes.txt", "application/pdf")).toBeNull()
  })
})