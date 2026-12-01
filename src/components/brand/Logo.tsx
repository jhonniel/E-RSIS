import { cn } from "@/lib/utils.ts"

type LogoProps = {
  compact?: boolean
  className?: string
}

export function Logo({ compact = false, className }: LogoProps) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#17324d" />
        <path d="M9 8.5h9.1L23 13.3V23.5a1 1 0 0 1-1 1H9.9a1 1 0 0 1-1-1v-14a1 1 0 0 1 1-1z" fill="#f7fafc" />
        <path d="M18.1 8.8v4.6H22.6" fill="none" stroke="#17324d" strokeWidth="1.2" />
        <path d="M12 17.2h8M12 20.4h5.2" fill="none" stroke="#1f6f8b" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
      {compact ? null : (
        <span className="min-w-0 leading-tight">
          <span className="block text-sm font-semibold tracking-tight">E-RSIS</span>
          <span className="block truncate text-[11px] text-muted-foreground">Records and issuance</span>
        </span>
      )}
    </span>
  )
}
