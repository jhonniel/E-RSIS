import type { ReactNode } from "react"
import { cn } from "@/lib/utils.ts"

type SectionCardProps = {
  title: string
  description?: string
  children: ReactNode
  className?: string
}

export function SectionCard({ title, description, children, className }: SectionCardProps) {
  return (
    <section className={cn("min-w-0 rounded-lg border border-border bg-card shadow-card", className)}>
      <div className="border-b border-border px-5 py-4">
        <h2 className="text-base font-semibold">{title}</h2>
        {description ? <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
      </div>
      <div className="px-5 py-4">{children}</div>
    </section>
  )
}
