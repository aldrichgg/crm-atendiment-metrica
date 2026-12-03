import { lazy, Suspense } from "react";
import { createBrowserRouter, Navigate, Outlet, useRouteError } from "react-router-dom";
import { AppShell, FullScreenLoader } from "@/components/layout/AppShell";
import { useSession } from "@/app/session";
import type { Permission } from "@/config/permissions";
import { NoPermission } from "@/components/common/Guards";
import { ErrorState } from "@/components/common/States";
import { LoginPage } from "@/features/auth/LoginPage";
import { AcceptInvitePage, ForgotPasswordPage, ResetPasswordPage, SelectOrganizationPage, SessionExpiredPage, UnauthorizedPage } from "@/features/auth/AuxAuthPages";
import { InboxPage } from "@/features/inbox/InboxPage";

const named = <T, K extends keyof T>(loader: () => Promise<T>, name: K) =>
  lazy(() => loader().then((m) => ({ default: m[name] as unknown as React.ComponentType })));

const DashboardPage = named(() => import("@/features/dashboard/DashboardPage"), "DashboardPage");
const PipelinePage = named(() => import("@/features/crm/PipelinePage"), "PipelinePage");
const ContactsPage = named(() => import("@/features/contacts/ContactsPage"), "ContactsPage");
const ContactPage = named(() => import("@/features/contacts/ContactPage"), "ContactPage");
const FollowupsPage = named(() => import("@/features/followups/FollowupsPage"), "FollowupsPage");
const CalendarPage = named(() => import("@/features/tasks/CalendarPage"), "CalendarPage");
const TasksPage = named(() => import("@/features/tasks/TasksPage"), "TasksPage");
const AgentsPage = named(() => import("@/features/agents/AgentsPage"), "AgentsPage");
const AgentPage = named(() => import("@/features/agents/AgentPage"), "AgentPage");
const AutomationsPage = named(() => import("@/features/automations/AutomationsPage"), "AutomationsPage");
const ReportsPage = named(() => import("@/features/reports/ReportsPage"), "ReportsPage");
const MarketingPage = named(() => import("@/features/reports/MarketingPage"), "MarketingPage");
const TeamPage = named(() => import("@/features/team/TeamPage"), "TeamPage");
const DepartmentsPage = named(() => import("@/features/team/DepartmentsPage"), "DepartmentsPage");
const IntegrationsPage = named(() => import("@/features/integrations/IntegrationsPage"), "IntegrationsPage");
const SettingsPage = named(() => import("@/features/settings/SettingsPage"), "SettingsPage");
const AdminLayout = named(() => import("@/features/admin/AdminPages"), "AdminLayout");
const AdminDashboard = named(() => import("@/features/admin/AdminPages"), "AdminDashboard");
const AdminOrganizations = named(() => import("@/features/admin/AdminPages"), "AdminOrganizations");
const AdminOrganization = named(() => import("@/features/admin/AdminPages"), "AdminOrganization");
const AdminUsers = named(() => import("@/features/admin/AdminPages"), "AdminUsers");
const AdminPlans = named(() => import("@/features/admin/AdminPages"), "AdminPlans");
const AdminIntegrations = named(() => import("@/features/admin/AdminPages"), "AdminIntegrations");
const AdminSettings = named(() => import("@/features/admin/AdminPages"), "AdminSettings");

function Guard({ permission, children }: { permission: Permission; children: React.ReactNode }) {
  const { can } = useSession();
  return can(permission) ? <>{children}</> : <NoPermission />;
}

function Lazy({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<FullScreenLoader />}>{children}</Suspense>;
}

function RouteError() {
  const err = useRouteError();
  return <ErrorState error={err} onRetry={() => location.reload()} className="h-full" />;
}

function HomeRedirect() {
  const { can } = useSession();
  return <Navigate to={can("reports.view") ? "/app/dashboard" : "/app/inbox"} replace />;
}

function PlatformAdminGate() {
  const { status, profile } = useSession();
  if (status === "loading") return <FullScreenLoader />;
  if (status === "signed_out") return <Navigate to="/login" replace />;
  if (!profile?.is_platform_admin) return <Navigate to="/unauthorized" replace />;
  return (
    <Lazy>
      <AdminLayout />
    </Lazy>
  );
}

const p = (permission: Permission, el: React.ReactNode) => (
  <Guard permission={permission}>
    <Lazy>{el}</Lazy>
  </Guard>
);

export const router = createBrowserRouter([
  { path: "/", element: <Navigate to="/app" replace /> },
  { path: "/login", element: <LoginPage /> },
  { path: "/forgot-password", element: <ForgotPasswordPage /> },
  { path: "/reset-password", element: <ResetPasswordPage /> },
  { path: "/accept-invite", element: <AcceptInvitePage /> },
  { path: "/select-organization", element: <SelectOrganizationPage /> },
  { path: "/session-expired", element: <SessionExpiredPage /> },
  { path: "/unauthorized", element: <UnauthorizedPage /> },
  {
    path: "/app",
    element: <AppShell />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <HomeRedirect /> },
      { path: "dashboard", element: p("reports.view", <DashboardPage />) },
      { path: "inbox", element: <Guard permission="inbox.view"><InboxPage /></Guard> },
      { path: "inbox/:conversationId", element: <Guard permission="inbox.view"><InboxPage /></Guard> },
      { path: "crm", element: p("crm.view", <PipelinePage />) },
      { path: "crm/:pipelineId", element: p("crm.view", <PipelinePage />) },
      { path: "contacts", element: p("contacts.view", <ContactsPage />) },
      { path: "contacts/:contactId", element: p("contacts.view", <ContactPage />) },
      { path: "followups", element: p("followups.manage", <FollowupsPage />) },
      { path: "calendar", element: p("tasks.manage", <CalendarPage />) },
      { path: "tasks", element: p("tasks.manage", <TasksPage />) },
      { path: "agents", element: p("agents.view", <AgentsPage />) },
      { path: "agents/:agentId", element: p("agents.view", <AgentPage />) },
      { path: "automations", element: p("automations.view", <AutomationsPage />) },
      { path: "reports", element: p("reports.view", <ReportsPage />) },
      { path: "marketing", element: p("marketing.view", <MarketingPage />) },
      { path: "team", element: p("team.view", <TeamPage />) },
      { path: "departments", element: p("team.view", <DepartmentsPage />) },
      { path: "integrations", element: p("integrations.view", <IntegrationsPage />) },
      { path: "settings", element: <Lazy><SettingsPage /></Lazy> },
      { path: "*", element: <HomeRedirect /> },
    ],
  },
  {
    path: "/admin",
    element: <PlatformAdminGate />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <Navigate to="/admin/dashboard" replace /> },
      { path: "dashboard", element: <Lazy><AdminDashboard /></Lazy> },
      { path: "organizations", element: <Lazy><AdminOrganizations /></Lazy> },
      { path: "organizations/:organizationId", element: <Lazy><AdminOrganization /></Lazy> },
      { path: "users", element: <Lazy><AdminUsers /></Lazy> },
      { path: "plans", element: <Lazy><AdminPlans /></Lazy> },
      { path: "integrations", element: <Lazy><AdminIntegrations /></Lazy> },
      { path: "settings", element: <Lazy><AdminSettings /></Lazy> },
    ],
  },
  { path: "*", element: <Navigate to="/app" replace /> },
]);

export { Outlet };
