import { EmptyState } from "@/components/dashboard/EmptyState.tsx"
import { PageHeader } from "@/components/layout/PageHeader.tsx"
import type { NavItem } from "@/config/navigation.ts"

export function ModulePage({ item }: { item: NavItem }) {
  return (
    <div>
      <PageHeader title={item.label} description={item.description} />
      <section className="rounded-lg border border-border bg-card px-5 py-5 shadow-card">
        <EmptyState icon={item.icon} title={item.emptyTitle} description={item.emptyDescription} />
      </section>
    </div>
  )
}
