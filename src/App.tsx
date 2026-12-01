import { BrowserRouter } from "react-router-dom"
import { AppProviders } from "@/app/providers.tsx"
import { AppRoutes } from "@/app/routes.tsx"

export default function App() {
  return (
    <AppProviders>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AppProviders>
  )
}
