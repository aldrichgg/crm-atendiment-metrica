import type { RoleKey } from "@/types/domain";

/**
 * Catálogo de permissões. Espelhado na tabela `permissions` / `role_permissions`
 * (supabase/migrations/0002). A interface usa este mapa apenas para UX;
 * a autorização efetiva acontece no backend (RLS + Edge Function).
 */
export const PERMISSIONS = [
  "inbox.view",
  "inbox.reply",
  "inbox.takeover",
  "inbox.transfer",
  "inbox.supervise_all",
  "crm.view",
  "crm.edit",
  "crm.configure",
  "contacts.view",
  "contacts.edit",
  "contacts.import",
  "contacts.export",
  "contacts.merge",
  "followups.manage",
  "tasks.manage",
  "agents.view",
  "agents.manage",
  "automations.view",
  "automations.manage",
  "reports.view",
  "marketing.view",
  "team.view",
  "team.manage",
  "departments.manage",
  "integrations.view",
  "integrations.manage",
  "settings.manage",
  "platform.admin",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ALL = [...PERMISSIONS];
const without = (...p: Permission[]) => ALL.filter((x) => !p.includes(x));

export const ROLE_PERMISSIONS: Record<RoleKey, Permission[]> = {
  superadmin: ALL,
  org_admin: without("platform.admin"),
  manager: without("platform.admin", "settings.manage", "integrations.manage", "team.manage", "agents.manage", "automations.manage", "crm.configure"),
  agent: [
    "inbox.view",
    "inbox.reply",
    "inbox.takeover",
    "inbox.transfer",
    "crm.view",
    "crm.edit",
    "contacts.view",
    "contacts.edit",
    "followups.manage",
    "tasks.manage",
    "agents.view",
  ],
  specialist: ["inbox.view", "inbox.reply", "inbox.takeover", "crm.view", "crm.edit", "contacts.view", "contacts.edit", "tasks.manage", "followups.manage"],
};

export const ROLE_LABEL: Record<RoleKey, string> = {
  superadmin: "Superadministrador Metrica IA",
  org_admin: "Administrador",
  manager: "Gestor",
  agent: "Atendente",
  specialist: "Especialista",
};

export function can(role: RoleKey | undefined, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}
