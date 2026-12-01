type SerialPanelProps = {
  available: number
  issued: number
}

export function SerialPanel({ available, issued }: SerialPanelProps) {
  return (
    <dl className="grid grid-cols-2 gap-3">
      <div className="rounded-md bg-muted p-4">
        <dt className="text-sm text-muted-foreground">Available</dt>
        <dd className="mt-2 text-2xl font-semibold tabular-nums">{available}</dd>
      </div>
      <div className="rounded-md bg-muted p-4">
        <dt className="text-sm text-muted-foreground">Issued</dt>
        <dd className="mt-2 text-2xl font-semibold tabular-nums">{issued}</dd>
      </div>
    </dl>
  )
}
