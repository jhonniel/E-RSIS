import {
  BadgeCheck,
  CircleCheck,
  ClipboardCheck,
  ClipboardList,
  Clock3,
  FileSignature,
  FileStack,
  Hash,
  History,
  ShieldCheck,
  Undo2,
  Users,
  type LucideIcon,
} from "lucide-react"

export const adminMetricIcons: Record<string, LucideIcon> = {
  total: FileStack,
  pending: Clock3,
  verification: ClipboardCheck,
  returned: Undo2,
  final: ShieldCheck,
  approved: BadgeCheck,
  completed: CircleCheck,
  individuals: Users,
}

export const clientMetricIcons: Record<string, LucideIcon> = {
  total: FileStack,
  draft: FileStack,
  submitted: Clock3,
  verification: ClipboardCheck,
  returned: Undo2,
  final: ShieldCheck,
  approved: BadgeCheck,
  completed: CircleCheck,
}

export const verifierMetricIcons: Record<string, LucideIcon> = {
  awaiting: ClipboardList,
  review: ClipboardCheck,
  returned: Undo2,
  forwarded: ShieldCheck,
  processed: History,
}

export const finalVerifierMetricIcons: Record<string, LucideIcon> = {
  awaiting: ClipboardList,
  review: ShieldCheck,
  returned: Undo2,
  approved: BadgeCheck,
  signature: FileSignature,
  signed: CircleCheck,
  serial: Hash,
}

export function pairMetrics(
  metrics: readonly { id: string; label: string; value: number; href: string }[],
  icons: Record<string, LucideIcon>,
) {
  return metrics.map((metric) => {
    const icon = icons[metric.id]
    if (!icon) {
      throw new Error(`No icon is registered for metric ${metric.id}.`)
    }
    return { metric, icon }
  })
}
