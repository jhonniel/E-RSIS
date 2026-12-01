import { handleApi } from "../../server/http/app.ts"

export const runtime = "nodejs"
export const maxDuration = 60

export function GET(request: Request) {
  return handleApi(request)
}

export function POST(request: Request) {
  return handleApi(request)
}

export function PUT(request: Request) {
  return handleApi(request)
}

export function DELETE(request: Request) {
  return handleApi(request)
}
