import * as Dialog from "@radix-ui/react-dialog"
import { X } from "lucide-react"
import { SidebarNav } from "@/components/layout/SidebarNav.tsx"
import { Logo } from "@/components/brand/Logo.tsx"
import { Button } from "@/components/ui/button.tsx"
import type { RoleId } from "@/config/roles.ts"
import { roleById } from "@/config/roles.ts"

type MobileNavProps = {
  role: RoleId
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function MobileNav({ role, open, onOpenChange }: MobileNavProps) {
  const workspace = roleById(role).workspace

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[#142033]/40 lg:hidden" />
        <Dialog.Content className="fixed inset-y-0 left-0 z-50 flex w-[min(100%,18rem)] flex-col bg-card shadow-card outline-none lg:hidden">
          <div className="flex h-16 items-center justify-between border-b border-border px-4">
            <Dialog.Title className="flex items-center">
              <Logo />
            </Dialog.Title>
            <Dialog.Description className="sr-only">{workspace} navigation</Dialog.Description>
            <Button variant="ghost" size="icon" aria-label="Close navigation" onClick={() => onOpenChange(false)}>
              <X className="size-4" />
            </Button>
          </div>
          <nav aria-label={workspace} className="flex-1 overflow-y-auto px-3 py-4">
            <SidebarNav role={role} onNavigate={() => onOpenChange(false)} />
          </nav>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
