/**
 * Tipos de domínio do Metrica CRM.
 * Espelham as tabelas propostas em supabase/migrations. Toda entidade isolada
 * por empresa carrega organization_id.
 */

export type UUID = string;
export type ISODate = string;

// ───────────── Multiempresa ─────────────
export type RoleKey = "superadmin" | "org_admin" | "manager" | "agent" | "specialist";

export interface Organization {
  id: UUID;
  name: string;
  slug: string;
  logo_url?: string | null;
  status: "active" | "suspended";
  plan?: "starter" | "professional" | "enterprise" | null;
  timezone: string;
  created_at: ISODate;
}

export interface Profile {
  id: UUID;
  full_name: string;
  email: string;
  avatar_url?: string | null;
  job_title?: string | null;
  is_platform_admin: boolean;
}

export type Availability = "online" | "away" | "busy" | "offline";

export interface OrganizationMember {
  id: UUID;
  organization_id: UUID;
  user_id: UUID;
  role: RoleKey;
  department_ids: UUID[];
  availability: Availability;
  active: boolean;
  last_activity_at?: ISODate | null;
}

export interface TeamMember extends OrganizationMember {
  profile: Profile;
  stats: { open_conversations: number; handled_total: number; avg_first_response_sec: number | null };
}

// ───────────── Atendimento ─────────────
export type ConversationStatus = "open" | "waiting" | "resolved";
export type HandlingMode = "ai" | "human" | "unassigned";
export type Priority = "low" | "normal" | "high" | "urgent";
export type Channel = "whatsapp";

export interface Department {
  id: UUID;
  organization_id: UUID;
  name: string;
  description?: string;
  color: string;
  distribution: "manual" | "round_robin" | "available" | "least_busy" | "n8n_rule";
  member_ids: UUID[];
  agent_ids: UUID[];
}

export interface Tag {
  id: UUID;
  organization_id: UUID;
  name: string;
  color: string;
}

export interface LeadSource {
  source: string; // ex.: "Meta Ads", "Google", "Indicação", "Orgânico"
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  campaign_id?: string;
  adset_id?: string;
  ad_id?: string;
  landing_page?: string;
  acquired_at?: ISODate;
}

export interface Contact {
  id: UUID;
  organization_id: UUID;
  /** Referência ao registro legado (ex.: contatos_agente.user_number). */
  legacy_contact_reference?: string | null;
  name: string;
  phone: string; // E.164 sem "+", ex.: 5512999999999
  email?: string | null;
  company?: string | null;
  avatar_url?: string | null;
  source: LeadSource;
  assigned_user_id?: UUID | null;
  department_id?: UUID | null;
  ai_enabled: boolean;
  tag_ids: UUID[];
  priority: Priority;
  custom_fields: Record<string, string>;
  ai_insights?: AiInsights | null;
  last_interaction_at?: ISODate | null;
  next_followup_at?: ISODate | null;
  created_at: ISODate;
  updated_at: ISODate;
}

export interface AiInsights {
  summary: string;
  collected: { label: string; value: string }[];
  intent?: string;
  sentiment?: "positive" | "neutral" | "negative";
  updated_at: ISODate;
}

export interface Conversation {
  id: UUID;
  organization_id: UUID;
  contact_id: UUID;
  connection_id: UUID;
  assigned_user_id?: UUID | null;
  department_id?: UUID | null;
  agent_id?: UUID | null;
  channel: Channel;
  status: ConversationStatus;
  priority: Priority;
  handling_mode: HandlingMode;
  unread_count: number;
  muted: boolean;
  last_message_preview: string;
  last_message_sender: SenderType;
  last_message_at: ISODate;
  last_inbound_at?: ISODate | null;
  opened_at: ISODate;
  resolved_at?: ISODate | null;
  created_at: ISODate;
}

/** Mudança de responsabilidade do atendimento (IA ⇄ humano). */
export interface HandlingEvent {
  id: UUID;
  type: string;
  actor_type: "user" | "ai" | "system";
  actor_id?: UUID | null;
  from_state?: { handling_mode?: HandlingMode; assigned_user_id?: UUID | null } | null;
  to_state?: { handling_mode?: HandlingMode; assigned_user_id?: UUID | null } | null;
  created_at: ISODate;
}

export type MessageDirection = "inbound" | "outbound";
export type SenderType = "contact" | "ai" | "human" | "system";
export type MessageType = "text" | "image" | "audio" | "video" | "document" | "note" | "event";
export type MessageStatus = "pending" | "sent" | "delivered" | "read" | "failed";

export interface Message {
  id: UUID;
  organization_id: UUID;
  conversation_id: UUID;
  contact_id: UUID;
  external_message_id?: string | null;
  client_message_id?: string | null;
  direction: MessageDirection;
  sender_type: SenderType;
  sender_id?: UUID | null;
  sender_name?: string | null;
  message_type: MessageType;
  content: string;
  media_url?: string | null;
  /** Caminho no bucket privado crm-media; o link é gerado sob demanda (get-media). */
  media_path?: string | null;
  media_mimetype?: string | null;
  media_filename?: string | null;
  media_size?: number | null;
  media_duration_sec?: number | null;
  quoted_message_id?: UUID | null;
  forwarded?: boolean;
  status: MessageStatus;
  error?: string | null;
  created_at: ISODate;
  sent_at?: ISODate | null;
  delivered_at?: ISODate | null;
  read_at?: ISODate | null;
}

export interface QuickReply {
  id: UUID;
  organization_id: UUID;
  title: string;
  shortcut: string;
  category: string;
  content: string;
  visibility: "organization" | "department" | "private";
  department_id?: UUID | null;
  created_by: UUID;
}

export interface Connection {
  id: UUID;
  organization_id: UUID;
  name: string;
  provider: "evolution_api";
  instance_name: string;
  phone_number?: string | null;
  status: IntegrationStatus;
  department_id?: UUID | null;
  agent_id?: UUID | null;
  last_checked_at?: ISODate | null;
}

// ───────────── CRM ─────────────
export interface Pipeline {
  id: UUID;
  organization_id: UUID;
  name: string;
  is_default: boolean;
}

export interface Stage {
  id: UUID;
  organization_id: UUID;
  pipeline_id: UUID;
  name: string;
  color: string;
  position: number;
  kind: "open" | "won" | "lost";
}

export type OpportunityStatus = "open" | "won" | "lost";

export interface Opportunity {
  id: UUID;
  organization_id: UUID;
  contact_id: UUID;
  pipeline_id: UUID;
  stage_id: UUID;
  assigned_user_id?: UUID | null;
  title: string;
  estimated_value: number;
  probability: number;
  expected_close_date?: ISODate | null;
  source: string;
  status: OpportunityStatus;
  lost_reason?: string | null;
  stage_entered_at: ISODate;
  position: number;
  created_at: ISODate;
  updated_at: ISODate;
}

export interface Note {
  id: UUID;
  organization_id: UUID;
  contact_id: UUID;
  opportunity_id?: UUID | null;
  author_id: UUID;
  content: string;
  created_at: ISODate;
  /** "chat" = nota interna escrita na conversa; ausente = anotação do contato. */
  source?: "contact" | "chat";
}

export type TaskStatus = "pending" | "done";

export interface Task {
  id: UUID;
  organization_id: UUID;
  title: string;
  description?: string;
  contact_id?: UUID | null;
  opportunity_id?: UUID | null;
  assigned_user_id: UUID;
  priority: Priority;
  due_at: ISODate;
  status: TaskStatus;
  kind: "task" | "call" | "meeting" | "followup";
  completed_at?: ISODate | null;
  created_at: ISODate;
}

export interface Activity {
  id: UUID;
  organization_id: UUID;
  contact_id?: UUID | null;
  opportunity_id?: UUID | null;
  conversation_id?: UUID | null;
  actor_type: "user" | "ai" | "system";
  actor_id?: UUID | null;
  actor_name: string;
  type:
    | "stage_changed"
    | "takeover"
    | "release_ai"
    | "transfer"
    | "assigned"
    | "note_added"
    | "task_created"
    | "conversation_closed"
    | "conversation_reopened"
    | "contact_created"
    | "contact_updated"
    | "followup_scheduled"
    | "specialist_forwarded"
    | "conversion";
  description: string;
  created_at: ISODate;
}

// ───────────── IA e automação ─────────────
export type FollowupType = "manual" | "automated" | "ai";
export type FollowupStatus =
  | "pending"
  | "scheduled"
  | "running"
  | "done"
  | "paused"
  | "cancelled"
  | "failed";

export interface Followup {
  id: UUID;
  organization_id: UUID;
  contact_id: UUID;
  assigned_user_id?: UUID | null;
  type: FollowupType;
  status: FollowupStatus;
  reason: string;
  planned_message: string;
  attempts: number;
  max_attempts: number;
  last_contact_at?: ISODate | null;
  scheduled_at: ISODate;
  /** Referência à linha correspondente na tabela legada follow_up. */
  legacy_followup_reference?: string | null;
  history: { at: ISODate; status: FollowupStatus; note: string }[];
}

export interface Agent {
  id: UUID;
  organization_id: UUID;
  name: string;
  description: string;
  role_label: string;
  department_id?: UUID | null;
  connection_id?: UUID | null;
  status: "active" | "paused" | "error" | "not_verified";
  n8n_workflow_id: string;
  n8n_workflow_name: string;
  /** Capacidades administrativas efetivamente suportadas pelo backend. */
  capabilities: { toggle_status: boolean; rename: boolean; edit_schedule: boolean; edit_prompt: boolean };
  stats: {
    active_conversations: number;
    handled_total: number;
    qualified_leads: number;
    forwarded_to_specialist: number;
    failures_7d: number;
    contacts_ai_disabled: number;
  };
  last_activity_at?: ISODate | null;
  knowledge_base: { title: string; kind: string; updated_at: ISODate }[];
}

export interface Automation {
  id: UUID;
  organization_id: UUID;
  name: string;
  description: string;
  trigger: string;
  action: string;
  status: "active" | "paused" | "draft";
  n8n_workflow_id?: string | null;
  n8n_workflow_name?: string | null;
  last_run_at?: ISODate | null;
  runs_total: number;
  failures_total: number;
}

export type IntegrationStatus = "connected" | "disconnected" | "pending_setup" | "error" | "not_verified";

export interface Integration {
  key: string;
  name: string;
  description: string;
  category: "messaging" | "automation" | "data" | "ai" | "productivity" | "marketing";
  status: IntegrationStatus;
  last_checked_at?: ISODate | null;
  note?: string;
}

export interface AppNotification {
  id: UUID;
  organization_id: UUID;
  user_id: UUID;
  type:
    | "new_message"
    | "new_lead"
    | "assigned"
    | "transferred"
    | "qualified"
    | "followup_due"
    | "task_overdue"
    | "message_failed"
    | "instance_disconnected"
    | "conversion"
    | "automation_failed";
  title: string;
  body: string;
  link?: string;
  read: boolean;
  created_at: ISODate;
}
