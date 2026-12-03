import {
  BarChart3,
  Bot,
  Building2,
  CalendarDays,
  CheckSquare,
  Contact,
  Kanban,
  LayoutDashboard,
  MessagesSquare,
  Plug,
  Repeat2,
  Settings,
  Target,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import type { Permission } from "./permissions";

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  permission?: Permission;
  badgeKey?: "inbox" | "followups" | "tasks";
}
export interface NavSection {
  label: string;
  items: NavItem[];
}

export const NAVIGATION: NavSection[] = [
  {
    label: "Operação",
    items: [
      { label: "Visão geral", to: "/app/dashboard", icon: LayoutDashboard, permission: "reports.view" },
      { label: "Atendimentos", to: "/app/inbox", icon: MessagesSquare, permission: "inbox.view", badgeKey: "inbox" },
      { label: "CRM / Pipeline", to: "/app/crm", icon: Kanban, permission: "crm.view" },
      { label: "Contatos", to: "/app/contacts", icon: Contact, permission: "contacts.view" },
      { label: "Follow-ups", to: "/app/followups", icon: Repeat2, permission: "followups.manage", badgeKey: "followups" },
      { label: "Agenda", to: "/app/calendar", icon: CalendarDays, permission: "tasks.manage" },
      { label: "Tarefas", to: "/app/tasks", icon: CheckSquare, permission: "tasks.manage", badgeKey: "tasks" },
    ],
  },
  {
    label: "Inteligência",
    items: [
      { label: "Agentes de IA", to: "/app/agents", icon: Bot, permission: "agents.view" },
      { label: "Automações", to: "/app/automations", icon: Workflow, permission: "automations.view" },
      { label: "Relatórios", to: "/app/reports", icon: BarChart3, permission: "reports.view" },
      { label: "Origem dos leads", to: "/app/marketing", icon: Target, permission: "marketing.view" },
    ],
  },
  {
    label: "Administração",
    items: [
      { label: "Equipe", to: "/app/team", icon: Users, permission: "team.view" },
      { label: "Departamentos", to: "/app/departments", icon: Building2, permission: "team.view" },
      { label: "Conexões", to: "/app/integrations", icon: Plug, permission: "integrations.view" },
      { label: "Configurações", to: "/app/settings", icon: Settings, permission: "settings.manage" },
    ],
  },
];

export const ROUTE_LABELS: Record<string, string> = Object.fromEntries(
  NAVIGATION.flatMap((s) => s.items.map((i) => [i.to, i.label])),
);
