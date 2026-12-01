import forge from "node-forge"
import { describe, expect, it } from "vitest"
import { CertificateError, inspectP12 } from "./certificate.ts"
import { buildOfficialPdf } from "./pdf.ts"
import { signPreparedPdf, verifySignedPdf } from "./pades.ts"

const password = "SecretPass1"

function certificateFile(options: { expired?: boolean } = {}): Buffer {
  const keys = forge.pki.rsa.generateKeyPair(2048)
  const certificate = forge.pki.createCertificate()
  certificate.publicKey = keys.publicKey
  certificate.serialNumber = "01a3"
  certificate.validity.notBefore = new Date("2020-01-01T00:00:00Z")
  certificate.validity.notAfter = new Date(options.expired ? "2020-01-02T00:00:00Z" : "2035-01-01T00:00:00Z")
  const attributes = [
    { name: "commonName", value: "Juan Dela Cruz" },
    { name: "organizationName", value: "E-RSIS" },
  ]
  certificate.setSubject(attributes)
  certificate.setIssuer(attributes)
  certificate.setExtensions([
    { name: "basicConstraints", cA: false },
    { name: "keyUsage", digitalSignature: true, nonRepudiation: true },
  ])
  certificate.sign(keys.privateKey, forge.md.sha256.create())
  const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [certificate], password, { algorithm: "3des" })
  return Buffer.from(forge.asn1.toDer(asn1).getBytes(), "binary")
}

async function signedPdf(file: Buffer) {
  const preview = inspectP12(file, password)
  const { pdf, widgetRect } = await buildOfficialPdf({
    organizationName: "E-RSIS",
    reference: "E-RSIS-2026-000001",
    documentDate: "2026-12-01",
    approvedAt: "2026-12-01",
    approver: "final@example.com",
    signerName: preview.commonName,
    persons: [{ sequence: 1, name: "Juan Dela Cruz", details: [{ label: "Nationality", value: "Filipino" }] }],
  })
  return signPreparedPdf({
    pdf,
    widgetRect,
    p12: file,
    password,
    signerName: preview.commonName,
    contactInfo: "final@example.com",
    reason: "E-RSIS approval",
    location: "E-RSIS",
    signingTime: new Date("2026-12-01T00:00:00Z"),
  })
}

describe("PAdES signatures", () => {
  it("signs a PDF and reports an untrusted certificate", async () => {
    const file = certificateFile()
    const preview = inspectP12(file, password)
    expect(preview.privateKeyPresent).toBe(true)
    expect(preview.canSign).toBe(true)
    expect(preview.fingerprint).toMatch(/^[a-f0-9]{64}$/)
    expect(JSON.stringify(preview)).not.toContain(password)

    const result = await signedPdf(file)
    expect(result.check.integrity).toBe("VALID")
    expect(result.check.trust).toBe("UNTRUSTED")
    expect(result.check.validationResult).toBe("UNTRUSTED")
    expect(result.check.certificateFingerprint).toBe(preview.fingerprint)
    expect(result.signed.includes("/ByteRange")).toBe(true)
    expect(JSON.stringify(result.check)).not.toContain(password)
  })

  it("rejects a changed PDF and an expired certificate", async () => {
    const file = certificateFile()
    const result = await signedPdf(file)
    const tampered = Buffer.from(result.signed)
    tampered[80] = tampered[80] === 65 ? 66 : 65
    expect(verifySignedPdf(tampered).integrity).toBe("INVALID")

    const expired = await signedPdf(certificateFile({ expired: true }))
    expect(expired.check.integrity).toBe("VALID")
    expect(expired.check.validationResult).toBe("EXPIRED")
  })

  it("does not echo the password when the file cannot be opened", () => {
    const file = certificateFile()
    expect(() => inspectP12(file, "wrong-password")).toThrow(CertificateError)
    try {
      inspectP12(file, "wrong-password")
    } catch (error) {
      expect(error).toBeInstanceOf(CertificateError)
      expect(error instanceof Error ? error.message : "").not.toContain("wrong-password")
    }
  })
})
