import { createHash } from "node:crypto"
import { pdflibAddPlaceholder } from "@signpdf/placeholder-pdf-lib"
import { P12Signer } from "@signpdf/signer-p12"
import signpdf from "@signpdf/signpdf"
import forge from "node-forge"
import type { PDFDocument } from "pdf-lib"
import type { SignatureCheck } from "../../shared/signature.ts"
import { validationNote } from "../../shared/signature.ts"
import { CertificateError } from "./certificate.ts"

const digestByOid: Record<string, () => forge.md.MessageDigest> = {
  "1.3.14.3.2.26": () => forge.md.sha1.create(),
  "2.16.840.1.101.3.4.2.1": () => forge.md.sha256.create(),
  "2.16.840.1.101.3.4.2.2": () => forge.md.sha384.create(),
  "2.16.840.1.101.3.4.2.3": () => forge.md.sha512.create(),
}

type Asn1Node = {
  value: Asn1Node[] | string
}

type SignatureCapture = {
  digestAlgorithm?: string
  authenticatedAttributes?: Asn1Node[]
  signature?: string
}

type VerifiedCertificate = forge.pki.Certificate & {
  publicKey: { verify?: (digest: string, signature: string) => boolean }
}

export async function signPreparedPdf(options: {
  pdf: PDFDocument
  widgetRect: number[]
  p12: Buffer
  password: string
  signerName: string
  contactInfo: string
  reason: string
  location: string
  signingTime: Date
}): Promise<{ signed: Buffer; unsigned: Buffer; sha256: string; unsignedSha256: string; check: SignatureCheck }> {
  const signer = new P12Signer(options.p12, { passphrase: options.password })
  try {
    await pdflibAddPlaceholder({
      pdfDoc: options.pdf,
      reason: options.reason,
      contactInfo: options.contactInfo,
      name: options.signerName,
      location: options.location,
      signingTime: options.signingTime,
      signatureLength: 16384,
      subFilter: "ETSI.CAdES.detached",
      widgetRect: options.widgetRect,
      appName: "E-RSIS",
    })
    const unsigned = Buffer.from(await options.pdf.save({ useObjectStreams: false }))
    const signed = await signPdfBytes(unsigned, signer, options.signingTime)
    const check = verifySignedPdf(signed)
    return { signed, unsigned, sha256: sha256(signed), unsignedSha256: sha256(unsigned), check }
  } catch (error) {
    if (error instanceof CertificateError) throw error
    throw new CertificateError("The document could not be signed.")
  } finally {
    discardSigner(signer)
  }
}

export function verifySignedPdf(pdf: Buffer): SignatureCheck {
  const documentSha256 = sha256(pdf)
  const invalid = (note = validationNote("INVALID")): SignatureCheck => ({
    integrity: "INVALID",
    trust: "INVALID",
    validationResult: "INVALID",
    documentSha256,
    certificateFingerprint: "",
    certificateSerial: "",
    signerName: "",
    signedAt: null,
    note,
  })

  try {
    const extracted = extractSignature(pdf)
    if (!extracted) return invalid()
    const message = forge.pkcs7.messageFromAsn1(forge.asn1.fromDer(extracted.pkcs7.toString("binary"))) as {
      certificates?: VerifiedCertificate[]
      rawCapture: SignatureCapture
    }
    const capture = message.rawCapture
    const attributes = capture.authenticatedAttributes
    if (!attributes || attributes.length === 0 || typeof capture.signature !== "string") return invalid()
    const createDigest = digestByOid[forge.asn1.derToOid(capture.digestAlgorithm ?? "")]
    if (!createDigest) return invalid()
    const attributeDigest = createDigest()
    attributeDigest.update(forge.asn1.toDer(forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, attributes as forge.asn1.Asn1[])).getBytes())
    const certificates = message.certificates ?? []
    const matched = certificates.find((certificate) => certificate.publicKey.verify?.(attributeDigest.digest().bytes(), capture.signature ?? "") === true)
    if (!matched) return invalid()
    const contentDigest = createDigest()
    contentDigest.update(extracted.signedBytes.toString("binary"))
    const storedDigest = messageDigest(attributes)
    if (!storedDigest || storedDigest !== contentDigest.digest().bytes()) return invalid()
    const expired = Date.now() < matched.validity.notBefore.getTime() || Date.now() > matched.validity.notAfter.getTime()
    const validationResult = expired ? "EXPIRED" : "UNTRUSTED"
    const commonName = matched.subject.getField("CN") as { value?: string } | null
    return {
      integrity: "VALID",
      trust: validationResult,
      validationResult,
      documentSha256,
      certificateFingerprint: fingerprintOf(matched),
      certificateSerial: matched.serialNumber,
      signerName: typeof commonName?.value === "string" ? commonName.value : "",
      signedAt: signingTime(attributes),
      note: validationNote(validationResult),
    }
  } catch {
    return invalid()
  }
}

export function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex")
}

function extractSignature(pdf: Buffer): { signedBytes: Buffer; pkcs7: Buffer } | null {
  const text = pdf.toString("latin1")
  const ranges = [...text.matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)]
  const contents = [...text.matchAll(/\/Contents\s*<([0-9A-Fa-f\s]+)>/g)]
  const range = ranges.at(-1)
  const content = contents.at(-1)
  if (!range || !content) return null
  const [start, length, secondStart, secondLength] = range.slice(1).map(Number)
  if ([start, length, secondStart, secondLength].some((value) => !Number.isInteger(value) || value < 0)) return null
  if (start + length > pdf.length || secondStart + secondLength > pdf.length) return null
  const hex = content[1]?.replace(/\s/g, "") ?? ""
  const raw = Buffer.from(hex, "hex")
  if (raw.length < 2 || raw[0] !== 0x30) return null
  const derLength = sequenceLength(raw)
  if (!derLength || derLength > raw.length) return null
  return {
    signedBytes: Buffer.concat([pdf.subarray(start, start + length), pdf.subarray(secondStart, secondStart + secondLength)]),
    pkcs7: raw.subarray(0, derLength),
  }
}

function sequenceLength(bytes: Buffer): number | null {
  const marker = bytes[1]
  if (marker === undefined) return null
  if (marker < 0x80) return 2 + marker
  const count = marker & 0x7f
  if (count === 0 || count > 4 || bytes.length < 2 + count) return null
  let length = 0
  for (let index = 0; index < count; index += 1) length = (length << 8) + (bytes[2 + index] ?? 0)
  return 2 + count + length
}

function messageDigest(attributes: Asn1Node[]): string | null {
  const attribute = attributes.find((item) => oidOf(item) === forge.pki.oids.messageDigest)
  const value = attribute?.value
  if (!Array.isArray(value)) return null
  const set = value[1]?.value
  if (!Array.isArray(set) || typeof set[0]?.value !== "string") return null
  return set[0].value
}

function signingTime(attributes: Asn1Node[]): string | null {
  const attribute = attributes.find((item) => oidOf(item) === forge.pki.oids.signingTime)
  const value = attribute?.value
  if (!Array.isArray(value)) return null
  const set = value[1]?.value
  if (!Array.isArray(set) || typeof set[0]?.value !== "string") return null
  const parsed = new Date(set[0].value)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

function oidOf(attribute: Asn1Node): string {
  if (!Array.isArray(attribute.value) || typeof attribute.value[0]?.value !== "string") return ""
  try {
    return forge.asn1.derToOid(attribute.value[0].value)
  } catch {
    return ""
  }
}

function fingerprintOf(certificate: forge.pki.Certificate): string {
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(certificate)).getBytes()
  const digest = forge.md.sha256.create()
  digest.update(der)
  return digest.digest().toHex()
}

async function signPdfBytes(pdf: Buffer, signer: P12Signer, signingTime: Date): Promise<Buffer> {
  const api = signpdf as unknown as {
    sign?: (pdfBuffer: Buffer, pdfSigner: P12Signer, time?: Date) => Promise<Buffer>
    SignPdf?: new () => { sign: (pdfBuffer: Buffer, pdfSigner: P12Signer, time?: Date) => Promise<Buffer> }
  }
  if (typeof api.sign === "function") return api.sign(pdf, signer, signingTime)
  if (api.SignPdf) return new api.SignPdf().sign(pdf, signer, signingTime)
  throw new CertificateError("The document could not be signed.")
}

function discardSigner(signer: P12Signer) {
  signer.options.passphrase = ""
  const material = signer.cert as { clear?: () => void }
  material.clear?.()
}
