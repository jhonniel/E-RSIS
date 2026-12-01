import forge from "node-forge"
import type { CertificatePreview } from "../../shared/signature.ts"

export class CertificateError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "CertificateError"
  }
}

const usageLabels = [
  "digitalSignature",
  "nonRepudiation",
  "keyEncipherment",
  "dataEncipherment",
  "keyAgreement",
  "keyCertSign",
  "cRLSign",
] as const

type KeyPair = {
  n?: { bitLength?: () => number; compareTo?: (other: unknown) => number }
  e?: { compareTo?: (other: unknown) => number }
  verify?: (digest: string, signature: string) => boolean
}

type ParsedCertificate = forge.pki.Certificate & {
  signatureOid?: string
  publicKey: KeyPair
}

export function decodeCertificate(value: string): Buffer {
  const cleaned = value.replace(/\s/g, "")
  if (cleaned.length < 64 || cleaned.length > 1_400_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    throw new CertificateError("Choose a .p12 or .pfx file.")
  }
  const bytes = Buffer.from(cleaned, "base64")
  if (bytes.length < 64 || bytes.length > 1_000_000) throw new CertificateError("Choose a .p12 or .pfx file.")
  return bytes
}

export function inspectP12(bytes: Buffer, password: string): CertificatePreview {
  if (!password) throw new CertificateError("Enter the certificate password.")
  const opened = openP12(bytes, password)
  const certificate = opened.certificate as ParsedCertificate
  const now = Date.now()
  const validFrom = certificate.validity.notBefore
  const validUntil = certificate.validity.notAfter
  const keyUsage = readUsage(certificate.getExtension("keyUsage"))
  const extendedKeyUsage = readUsage(certificate.getExtension("extKeyUsage"))
  const commonName = fieldValue(certificate.subject, "CN")
  return {
    fingerprint: fingerprintOf(certificate),
    serialNumber: certificate.serialNumber.slice(0, 128),
    commonName: commonName.slice(0, 200),
    organization: fieldValue(certificate.subject, "O").slice(0, 200),
    issuer: distinguishedName(certificate.issuer).slice(0, 500),
    validFrom: validFrom.toISOString(),
    validUntil: validUntil.toISOString(),
    publicKeyAlgorithm: algorithmOf(certificate.publicKey),
    signatureAlgorithm: signatureAlgorithm(certificate).slice(0, 80),
    keyUsage,
    extendedKeyUsage,
    privateKeyPresent: opened.privateKeyPresent,
    canSign: keyUsage.includes("digitalSignature") || keyUsage.includes("nonRepudiation"),
    withinValidity: validFrom.getTime() <= now && now <= validUntil.getTime(),
  }
}

export function sameFingerprint(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase()
}

function openP12(bytes: Buffer, password: string): { certificate: forge.pki.Certificate; privateKeyPresent: boolean } {
  let p12: forge.pkcs12.Pkcs12Pfx
  try {
    const asn1 = forge.asn1.fromDer(bytes.toString("binary"))
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, password)
  } catch {
    throw new CertificateError("The certificate password is incorrect, or the file is not a PKCS#12 certificate.")
  }

  const certificates = bags(p12, forge.pki.oids.certBag).map((bag) => bag.cert).filter((cert) => cert !== undefined)
  const keys = [...bags(p12, forge.pki.oids.pkcs8ShroudedKeyBag), ...bags(p12, forge.pki.oids.keyBag)]
    .map((bag) => bag.key)
    .filter((key) => key !== undefined)
  if (certificates.length === 0) throw new CertificateError("The file does not contain a certificate.")
  const privateKey = keys[0]
  if (!privateKey) return { certificate: certificates[0]!, privateKeyPresent: false }
  const matched = certificates.find((certificate) => sameKey(certificate.publicKey as KeyPair, privateKey as KeyPair))
  if (!matched) throw new CertificateError("The file does not contain a certificate for its private key.")
  return { certificate: matched, privateKeyPresent: true }
}

function bags(p12: forge.pkcs12.Pkcs12Pfx, bagType: string): forge.pkcs12.Bag[] {
  return p12.getBags({ bagType })[bagType] ?? []
}

function sameKey(publicKey: KeyPair, privateKey: KeyPair): boolean {
  if (!publicKey.n?.compareTo || !publicKey.e?.compareTo || !privateKey.n || !privateKey.e) return false
  return publicKey.n.compareTo(privateKey.n) === 0 && publicKey.e.compareTo(privateKey.e) === 0
}

function fingerprintOf(certificate: forge.pki.Certificate): string {
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(certificate)).getBytes()
  const digest = forge.md.sha256.create()
  digest.update(der)
  return digest.digest().toHex()
}

function fieldValue(name: forge.pki.Certificate["subject"], key: string): string {
  const field = name.getField(key) as { value?: string } | null
  return typeof field?.value === "string" ? field.value : ""
}

function distinguishedName(name: forge.pki.Certificate["subject"]): string {
  return name.attributes
    .map((attribute) => `${attribute.shortName || attribute.name || "DN"}=${String(attribute.value ?? "")}`)
    .join(", ")
}

function algorithmOf(publicKey: KeyPair): string {
  const bits = publicKey.n?.bitLength?.()
  return bits ? `RSA-${bits}` : "RSA"
}

function signatureAlgorithm(certificate: ParsedCertificate): string {
  const oid = certificate.signatureOid ?? ""
  const named = oid ? forge.pki.oids[oid] : ""
  return named || oid || "unknown"
}

function readUsage(extension: unknown): string[] {
  if (!extension || typeof extension !== "object") return []
  const record = extension as Record<string, unknown>
  const selected = usageLabels.filter((name) => record[name] === true)
  const extras = Object.entries(record)
    .filter(([key, value]) => value === true && !usageLabels.includes(key as (typeof usageLabels)[number]))
    .map(([key]) => key)
    .filter((key) => !["name", "id", "critical"].includes(key))
  return [...selected, ...extras].slice(0, 12)
}
