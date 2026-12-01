import { Inbox } from "lucide-react"
import { EmptyState } from "@/components/dashboard/EmptyState.tsx"

type Column<T> = {
  header: string
  cell: (row: T) => string
}

type RecordTableProps<T extends { id: string }> = {
  caption: string
  columns: readonly Column<T>[]
  rows: readonly T[]
  emptyTitle: string
  emptyDescription: string
}

export function RecordTable<T extends { id: string }>({
  caption,
  columns,
  rows,
  emptyTitle,
  emptyDescription,
}: RecordTableProps<T>) {
  return (
    <div className="max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label={caption}>
      <table className="w-full min-w-[36rem] text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border text-muted-foreground">
            {columns.map((column) => (
              <th key={column.header} scope="col" className="px-1 py-3 font-medium">
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="py-2">
                <EmptyState icon={Inbox} title={emptyTitle} description={emptyDescription} />
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.id} className="border-b border-border last:border-0">
                {columns.map((column) => (
                  <td key={column.header} className="px-1 py-3">
                    {column.cell(row)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}
