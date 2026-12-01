import { useState, type ReactNode } from "react"
import { Header } from "@/components/layout/Header.tsx"
import { MobileNav } from "@/components/layout/MobileNav.tsx"
import { Sidebar } from "@/components/layout/Sidebar.tsx"
import type { RoleId } from "@/config/roles.ts"
import { roleById } from "@/config/roles.ts"

const STORAGE_KEY = "ersis.sidebar.collapsed"

function readCollapsed() {
  if (typeof window === "undefined") return false
  return window.localStorage.getItem(STORAGE_KEY) === "1"
}

type AppShellProps = {
  role: RoleId
  children: ReactNode
}

export function AppShell({ role, children }: AppShellProps) {
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [mobileOpen, setMobileOpen] = useState(false)
  const workspace = roleById(role).workspace

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current
      window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0")
      return next
    })
  }

  return (
    <div className="min-h-screen bg-background">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <div className="lg:flex">
        <Sidebar role={role} collapsed={collapsed} onToggle={toggleCollapsed} />
        <MobileNav role={role} open={mobileOpen} onOpenChange={setMobileOpen} />
        <div className="min-w-0 flex-1">
          <Header workspace={workspace} onMenu={() => setMobileOpen(true)} />
          <main id="content" className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
            {children}
          </main>
        </div>
      </div>
    </div>
  )
}
