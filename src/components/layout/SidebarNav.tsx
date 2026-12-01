import { NavLink } from "react-router-dom"
import { navigation } from "@/config/navigation.ts"
import type { RoleId } from "@/config/roles.ts"
import { cn } from "@/lib/utils.ts"

type SidebarNavProps = {
  role: RoleId
  collapsed?: boolean
  onNavigate?: () => void
}

export function SidebarNav({ role, collapsed = false, onNavigate }: SidebarNavProps) {
  return (
    <div className="flex flex-col gap-1">
      {navigation[role].map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          title={collapsed ? item.label : undefined}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              "flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-medium text-foreground/80 hover:bg-muted",
              isActive && "bg-secondary text-primary",
              collapsed && "justify-center px-0",
            )
          }
        >
          <item.icon className="size-4 shrink-0" aria-hidden="true" />
          <span className={cn("truncate", collapsed && "sr-only")}>{item.label}</span>
        </NavLink>
      ))}
    </div>
  )
}
