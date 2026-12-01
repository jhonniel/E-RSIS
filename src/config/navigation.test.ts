import { describe, expect, it } from "vitest"
import { navigation } from "./navigation.ts"
import { roles } from "./roles.ts"

describe("navigation", () => {
  it("gives every role a dashboard and unique paths inside its workspace", () => {
    for (const role of roles) {
      const items = navigation[role.id]
      expect(items[0]?.to).toBe(role.path)
      expect(items[0]?.end).toBe(true)

      const paths = items.map((item) => item.to)
      expect(new Set(paths).size).toBe(paths.length)

      for (const path of paths) {
        expect(path === role.path || path.startsWith(`${role.path}/`)).toBe(true)
      }

      for (const item of items) {
        expect(item.label.length).toBeGreaterThan(0)
        expect(item.description.length).toBeGreaterThan(0)
        expect(item.emptyTitle.length).toBeGreaterThan(0)
        expect(item.emptyDescription.length).toBeGreaterThan(0)
      }
    }
  })
})
