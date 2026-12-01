import { PanelLeftClose, PanelLeftOpen } from "lucide-react"
import { SidebarNav } from "@/components/layout/SidebarNav.tsx"
import { Logo } from "@/components/brand/Logo.tsx"
import { Button } from "@/components/ui/button.tsx"
import type { RoleId } from "@/config/roles.ts"
import { roleById } from "@/config/roles.ts"
import { cn } from "@/lib/utils.ts"

type SidebarProps = {
  role: RoleId
  collapsed: boolean
  onToggle: () => void
}

export function Sidebar({ role, collapsed, onToggle }: SidebarProps) {
  const workspace = roleById(role).workspace

  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-card transition-[width] duration-200 lg:flex",
        collapsed ? "w-[4.75rem]" : "w-64",
      )}
    >
      <div className={cn("flex h-16 items-center border-b border-border px-4", collapsed && "justify-center px-2")}>
        <Logo compact={collapsed} />
      </div>
      <nav aria-label={workspace} className="flex-1 overflow-y-auto px-3 py-4">
        <SidebarNav role={role} collapsed={collapsed} />
      </nav>
      <div className="border-t border-border p-3">
        <Button
          variant="ghost"
          className={cn("w-full", collapsed ? "px-0" : "justify-start")}
          aria-pressed={collapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={onToggle}
        >
          {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          <span className={cn(collapsed && "sr-only")}>{collapsed ? "Expand" : "Collapse"}</span>
        </Button>
      </div>
    </aside>
  )
}
