export class HttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function raiseToHttp(error: { message: string }): HttpError {
  const message = error.message
  if (message.includes("Not allowed")) {
    return new HttpError(403, "forbidden", "You do not have access to this action.")
  }
  if (message.toLowerCase().includes("not found")) {
    if (message.toLowerCase().includes("application")) {
      return new HttpError(404, "not_found", "Application not found.")
    }
    if (message.toLowerCase().includes("individual")) {
      return new HttpError(404, "not_found", "Individual not found.")
    }
    if (message.toLowerCase().includes("document")) {
      return new HttpError(404, "not_found", "Document not found.")
    }
    if (message.toLowerCase().includes("field")) return new HttpError(404, "not_found", "Field not found.")
    if (message.toLowerCase().includes("notification")) {
      return new HttpError(404, "not_found", "Notification not found.")
    }
    if (message.toLowerCase().includes("serial")) return new HttpError(404, "not_found", "Serial number not found.")
    if (message.toLowerCase().includes("certificate")) return new HttpError(404, "not_found", "Certificate not found.")
    if (message.toLowerCase().includes("signature not found")) {
      return new HttpError(404, "not_found", "Signature not found.")
    }
    return new HttpError(404, "not_found", "Account not found.")
  }
  if (message.includes("not editable")) {
    return new HttpError(409, "not_editable", "This application can no longer be changed.")
  }
  if (
    message.includes("at least one individual") ||
    message.includes("first and last name") ||
    message.includes("Date of birth") ||
    message.includes("valid sex") ||
    message.includes("civil status") ||
    message.includes("required fields") ||
    message.includes("maximum number") ||
    message.includes("80 characters") ||
    message.includes("valid email") ||
    message.includes("Invalid document") ||
    message.includes("field with this key") ||
    message.includes("valid field type") ||
    message.includes("Enter a label") ||
    message.includes("already under review") ||
    message.includes("already assigned") ||
    message.includes("not waiting for verification") ||
    message.includes("Start the review") ||
    message.includes("correction instructions") ||
    message.includes("before forwarding") ||
    message.includes("valid field") ||
    message.includes("field result") ||
    message.includes("valid comment") ||
    message.includes("Enter a comment") ||
    message.includes("individual for that field") ||
    message.includes("active verifier") ||
    message.includes("valid queue") ||
    message.includes("500 characters") ||
    message.includes("2000 characters") ||
    message.includes("not waiting for final review") ||
    message.includes("Start the final review") ||
    message.includes("already under final review") ||
    message.includes("active final verifier") ||
    message.includes("final verifier is already assigned") ||
    message.includes("already registered") ||
    message.includes("not authorized") ||
    message.includes("validity period") ||
    message.includes("not waiting for a signature") ||
    message.includes("already has a signature") ||
    message.includes("signature type is not allowed") ||
    message.includes("not marked for digital signing") ||
    message.includes("selected certificate") ||
    message.includes("could not be verified") ||
    message.includes("valid certificate") ||
    message.includes("already in the inventory") ||
    message.includes("duplicate serial") ||
    message.includes("numbering format") ||
    message.includes("digit length") ||
    message.includes("between 1 and 500") ||
    message.includes("5000 serial numbers") ||
    message.includes("at least one serial") ||
    message.includes("before issuing") ||
    message.includes("not waiting for serial issuance") ||
    message.includes("Not enough serial numbers") ||
    message.includes("valid serial state") ||
    message.includes("valid serial number") ||
    message.includes("available serial number") ||
    message.includes("serial number file") ||
    message.includes("numbering format before generating") ||
    message.includes("valid report") ||
    message.includes("Exports include 5000")
  ) {
    return new HttpError(400, "invalid_request", message.replace(/^ERROR:\s*/i, ""))
  }
  if (message.includes("last active admin")) {
    return new HttpError(409, "last_admin", "The last active admin cannot be removed.")
  }
  if (message.includes("own admin access")) {
    return new HttpError(409, "own_admin", "You cannot remove your own admin access.")
  }
  return new HttpError(400, "account_not_saved", "The account could not be saved.")
}
