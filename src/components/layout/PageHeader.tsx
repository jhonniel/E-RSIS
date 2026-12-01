import type { ReactNode } from "react"
import { useDocumentTitle } from "@/hooks/useDocumentTitle.ts"

type PageHeaderProps = {
  title: string
  description: string
  accessory?: ReactNode
}

export function PageHeader({ title, description, accessory }: PageHeaderProps) {
  useDocumentTitle(title)

  return (
    <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">{description}</p>
      </div>
      {accessory}
    </header>
  )
}
