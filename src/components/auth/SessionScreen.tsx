import { Logo } from "@/components/brand/Logo.tsx"

export function SessionScreen() {
  return (
    <main className="grid min-h-screen place-items-center px-6">
      <div className="grid justify-items-center gap-4">
        <Logo />
        <p className="text-sm text-muted-foreground">Checking your session</p>
      </div>
    </main>
  )
}
