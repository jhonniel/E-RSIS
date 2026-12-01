import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { loadEnv, type Connect } from "vite"
import { defineConfig } from "vitest/config"
import { handleNodeRequest } from "./server/dev.ts"

const apiHandler: Connect.NextHandleFunction = (request, response, next) => {
  const pathname = request.url?.split("?")[0] ?? ""
  if (!pathname.startsWith("/api/v1")) {
    next()
    return
  }

  void handleNodeRequest(request, response).catch(() => {
    if (response.headersSent) return
    response.statusCode = 500
    response.setHeader("Content-Type", "application/json")
    response.setHeader("Cache-Control", "no-store")
    response.end(
      JSON.stringify({
        ok: false,
        error: { code: "internal", message: "The request could not be completed." },
      }),
    )
  })
}

export default defineConfig(({ mode }) => {
  const loaded: Record<string, string> = loadEnv(mode, process.cwd(), "")
  for (const [key, value] of Object.entries(loaded)) {
    if (process.env[key] === undefined) process.env[key] = value
  }

  return {
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "ersis-api",
      configureServer(server) {
        server.middlewares.use(apiHandler)
      },
      configurePreviewServer(server) {
        server.middlewares.use(apiHandler)
      },
    },
  ],
  resolve: {
    alias: {
      "@": path.resolve(process.cwd(), "src"),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setup.ts",
  },
  }
})
