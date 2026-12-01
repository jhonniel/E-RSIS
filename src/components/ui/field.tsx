import type { ComponentProps, ReactNode } from "react"
import { cn } from "@/lib/utils.ts"

export const inputClass =
  "h-11 w-full rounded-md border border-input bg-card px-3 text-sm font-normal text-foreground outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"

type TextFieldProps = ComponentProps<"input"> & {
  label: string
  hint?: string
}

export function TextField({ label, hint, id, name, className, ...props }: TextFieldProps) {
  const fieldId = id ?? name
  return (
    <label className="grid gap-1.5 text-sm font-medium" htmlFor={fieldId}>
      {label}
      <input id={fieldId} name={name} className={cn(inputClass, className)} {...props} />
      {hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
    </label>
  )
}

type SelectFieldProps = ComponentProps<"select"> & {
  label: string
  children: ReactNode
}

export function SelectField({ label, id, name, className, children, ...props }: SelectFieldProps) {
  const fieldId = id ?? name
  return (
    <label className="grid gap-1.5 text-sm font-medium" htmlFor={fieldId}>
      {label}
      <select id={fieldId} name={name} className={cn(inputClass, className)} {...props}>
        {children}
      </select>
    </label>
  )
}

type TextAreaProps = ComponentProps<"textarea"> & {
  label: string
  hint?: string
}

export function TextArea({ label, hint, id, name, className, ...props }: TextAreaProps) {
  const fieldId = id ?? name
  return (
    <label className="grid gap-1.5 text-sm font-medium" htmlFor={fieldId}>
      {label}
      <textarea
        id={fieldId}
        name={name}
        className={cn(
          "min-h-24 w-full rounded-md border border-input bg-card px-3 py-2 text-sm font-normal text-foreground outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          className,
        )}
        {...props}
      />
      {hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
    </label>
  )
}

export function FormMessage({ tone, children }: { tone: "danger" | "success" | "warning"; children: ReactNode }) {
  return (
    <p
      role="alert"
      className={cn("text-sm", tone === "danger" ? "text-destructive" : tone === "warning" ? "text-warning" : "text-success")}
    >
      {children}
    </p>
  )
}
