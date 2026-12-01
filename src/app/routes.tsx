import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom"
import { SessionScreen } from "@/components/auth/SessionScreen.tsx"
import { AppShell } from "@/components/layout/AppShell.tsx"
import { useAuth } from "@/auth/useAuth.ts"
import { navigation, type NavItem } from "@/config/navigation.ts"
import type { RoleId } from "@/config/roles.ts"
import { roles } from "@/config/roles.ts"
import { AdminDashboard } from "@/pages/admin/DashboardPage.tsx"
import { FieldsPage } from "@/pages/admin/FieldsPage.tsx"
import { ReportsPage } from "@/pages/admin/ReportsPage.tsx"
import { UserDetailPage } from "@/pages/admin/UserDetailPage.tsx"
import { UsersPage } from "@/pages/admin/UsersPage.tsx"
import { ApplicationEditorPage } from "@/pages/applications/ApplicationEditorPage.tsx"
import { ApplicationListPage } from "@/pages/applications/ApplicationListPage.tsx"
import { ChangePasswordPage } from "@/pages/ChangePasswordPage.tsx"
import { ClientDashboard } from "@/pages/client/DashboardPage.tsx"
import { DocumentsPage } from "@/pages/client/DocumentsPage.tsx"
import { NewApplicationPage } from "@/pages/client/NewApplicationPage.tsx"
import { NotificationsPage } from "@/pages/client/NotificationsPage.tsx"
import { FinalVerifierDashboard } from "@/pages/final-verifier/DashboardPage.tsx"
import { CertificatesPage } from "@/pages/certificates/CertificatesPage.tsx"
import { FinalQueuePage } from "@/pages/final-verifier/QueuePage.tsx"
import { SerialNumbersPage } from "@/pages/serials/SerialNumbersPage.tsx"
import { SignaturesPage } from "@/pages/signatures/SignaturesPage.tsx"
import { ForbiddenPage } from "@/pages/ForbiddenPage.tsx"
import { LoginPage } from "@/pages/LoginPage.tsx"
import { ModulePage } from "@/pages/ModulePage.tsx"
import { NotFoundPage } from "@/pages/NotFoundPage.tsx"
import { ResetPasswordPage } from "@/pages/ResetPasswordPage.tsx"
import { VerifierDashboard } from "@/pages/verifier/DashboardPage.tsx"
import { VerifierQueuePage } from "@/pages/verifier/QueuePage.tsx"
import { homeForRole } from "../../shared/roles.ts"

function RoleLayout({ role }: { role: RoleId }) {
  return (
    <AppShell role={role}>
      <Outlet />
    </AppShell>
  )
}

function pageFor(item: NavItem) {
  if (item.to === "/admin/users") return <UsersPage />
  if (item.to === "/admin/applications") return <ApplicationListPage basePath="/admin/applications" canCreate={false} />
  if (item.to === "/admin/settings") return <FieldsPage />
  if (item.to === "/client/applications") return <ApplicationListPage basePath="/client/applications" canCreate />
  if (item.to === "/client/applications/new") return <NewApplicationPage />
  if (item.to === "/client/documents") return <DocumentsPage />
  if (item.to === "/client/notifications") return <NotificationsPage />
  if (item.to === "/verifier/queue") return <VerifierQueuePage view="queue" />
  if (item.to === "/verifier/under-review") return <VerifierQueuePage view="review" />
  if (item.to === "/verifier/returned") return <VerifierQueuePage view="returned" />
  if (item.to === "/verifier/forwarded") return <VerifierQueuePage view="forwarded" />
  if (item.to === "/verifier/history") return <VerifierQueuePage view="history" />
  if (item.to === "/final-verifier/review") return <FinalQueuePage view="switch" />
  if (item.to === "/final-verifier/returned") return <FinalQueuePage view="returned" />
  if (item.to === "/final-verifier/approved") return <FinalQueuePage view="approved" />
  if (item.to === "/final-verifier/signatures" || item.to === "/admin/signatures") return <SignaturesPage />
  if (item.to === "/final-verifier/serial-issuance") return <FinalQueuePage view="serial" />
  if (item.to === "/admin/certificates" || item.to === "/final-verifier/certificates") return <CertificatesPage />
  if (item.to === "/admin/serial-numbers" || item.to === "/client/serial-numbers") return <SerialNumbersPage />
  if (item.to === "/admin/reports") return <ReportsPage />
  return <ModulePage item={item} />
}

function Dashboard({ role }: { role: RoleId }) {
  switch (role) {
    case "admin":
      return <AdminDashboard />
    case "client":
      return <ClientDashboard />
    case "verifier":
      return <VerifierDashboard />
    case "final_verifier":
      return <FinalVerifierDashboard />
  }
}

function RequireAuth() {
  const auth = useAuth()
  const location = useLocation()
  if (auth.status === "loading") return <SessionScreen />
  if (!auth.user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (auth.user.mustChangePassword && location.pathname !== "/account/password") {
    return <Navigate to="/account/password" replace />
  }
  return <Outlet />
}

function RequireRole({ role }: { role: RoleId }) {
  const auth = useAuth()
  if (auth.user?.role !== role) return <ForbiddenPage />
  return <Outlet />
}

function GuestOnly() {
  const auth = useAuth()
  if (auth.status === "loading") return <SessionScreen />
  if (auth.user?.mustChangePassword) return <Navigate to="/account/password" replace />
  if (auth.user) return <Navigate to={homeForRole(auth.user.role)} replace />
  return <Outlet />
}

function HomeRedirect() {
  const auth = useAuth()
  if (auth.status === "loading") return <SessionScreen />
  if (!auth.user) return <Navigate to="/login" replace />
  if (auth.user.mustChangePassword) return <Navigate to="/account/password" replace />
  return <Navigate to={homeForRole(auth.user.role)} replace />
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route element={<GuestOnly />}>
        <Route path="/login" element={<LoginPage />} />
      </Route>
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route element={<RequireAuth />}>
        <Route path="/account/password" element={<ChangePasswordPage />} />
        {roles.map((role) => (
          <Route key={role.id} path={role.path} element={<RequireRole role={role.id} />}>
            <Route element={<RoleLayout role={role.id} />}>
              <Route index element={<Dashboard role={role.id} />} />
              {navigation[role.id]
                .filter((item) => !item.end)
                .map((item) => (
                  <Route
                    key={item.to}
                    path={item.to.slice(role.path.length + 1)}
                    element={pageFor(item)}
                  />
                ))}
              {role.id === "admin" ? <Route path="users/:code" element={<UserDetailPage />} /> : null}
              {role.id === "admin" || role.id === "client" || role.id === "verifier" || role.id === "final_verifier" ? (
                <Route path="applications/:code" element={<ApplicationEditorPage />} />
              ) : null}
            </Route>
          </Route>
        ))}
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
