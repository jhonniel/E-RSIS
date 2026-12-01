export function PasswordRules() {
  return (
    <ul className="grid gap-1 text-xs text-muted-foreground">
      <li>At least 12 characters</li>
      <li>One lowercase letter, one uppercase letter, and one number</li>
    </ul>
  )
}
