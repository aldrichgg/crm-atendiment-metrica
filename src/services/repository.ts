/**
 * Contrato único de acesso a dados. As telas dependem SOMENTE desta interface.
 * Implementação: src/services/live/live-repository.ts (Supabase + Edge Function crm-gateway)
 *
 * Todas as operações recebem o contexto (organização + usuário). O usuário é derivado do JWT no servidor; o valor do cliente é apenas uma dica.
 */
import type {
  Activity,
  Agent,
  AppNotification,
  Automation,
  Connection,
  Contact,
  Conversation,
  Department,
  Followup,
  FollowupStatus,
  Integration,
  Message,
  MessageType,
  Note,
  Opportunity,
  Organization,
  OrganizationMember,
  Pipeline,
  Priority,
  Profile,
  QuickReply,
  Stage,
  Tag,
  Task,
  TeamMember,
  HandlingEvent,
} from "@/types/domain";
import type { DashboardData, DashboardFilters, DateRange } from "./analytics";

export interface PlatformOverview {
  orgs: (Organization & { users: number; agents: number; connections: Connection[]; messages: number; conversations: number })[];
  users: { id: string; user_id: string; organization_id: string; role: OrganizationMember["role"]; active: boolean; profile: Profile; org: string }[];
}

export interface Ctx {
  orgId: string;
  userId: string;
}

export type InboxTab = "all" | "mine" | "unassigned" | "waiting" | "ai" | "resolved";
export interface InboxFilters {
  tab: InboxTab;
  search?: string;
  departmentId?: string;
  assigneeId?: string;
  tagId?: string;
  priority?: Priority;
  stageId?: string;
  unreadOnly?: boolean;
  unansweredOnly?: boolean;
  sort?: "recent" | "oldest" | "priority" | "waiting";
}

export interface ConversationView extends Conversation {
  contact: Contact;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export interface ContactQuery {
  search?: string;
  tagId?: string;
  assigneeId?: string;
  source?: string;
  aiStatus?: "on" | "off";
  page: number;
  pageSize: number;
  sort: { field: "name" | "created_at" | "last_interaction_at"; dir: "asc" | "desc" };
}

export interface ContactListItem extends Contact {
  stage?: Stage | null;
  duplicate_of?: string | null;
}

export interface SendMessageInput {
  conversation_id: string;
  message_type: MessageType;
  content: string;
  client_message_id: string;
  quoted_message_id?: string | null;
  media?: { filename: string; mimetype: string; size: number; url: string; duration_sec?: number };
}

export interface RealtimeEvent {
  table: "crm_mensagens" | "crm_conversas" | "crm_oportunidades" | "crm_notificacoes" | "crm_contatos" | "crm_followups" | "crm_tarefas";
  type: "INSERT" | "UPDATE" | "DELETE";
  orgId: string;
  id: string;
  conversationId?: string;
}

export interface InviteMemberInput {
  email: string;
  role: Exclude<OrganizationMember["role"], "superadmin">;
  full_name?: string;
  department_id?: string | null;
}

export interface InviteMemberResult {
  user_id: string;
  /** invited: conta nova (ou sem senha) — enviar o link; added: conta existente vinculada à organização. */
  status: "invited" | "added";
  invite_link: string | null;
}

export interface UpdateMemberInput {
  member_id: string;
  role?: Exclude<OrganizationMember["role"], "superadmin">;
  active?: boolean;
  department_ids?: string[];
  full_name?: string;
  job_title?: string;
}

export interface NewOrganizationInput {
  name: string;
  slug: string;
  plan: "starter" | "professional" | "enterprise";
}

export type BusinessHours = Record<string, { open: boolean; start: string; end: string }>;

export interface OrgSettings {
  business_hours: BusinessHours;
  retention_months: number;
}

export interface CustomField {
  id: string;
  entity: string;
  key: string;
  label: string;
  type: "text" | "number" | "date" | "select";
  options: string[] | null;
  position: number;
}

export interface MediaLink {
  url: string;
  mimetype: string | null;
  file_name: string | null;
  /** Segundos até o link expirar. */
  expires_in: number;
}

export interface CrmRepository {
  readonly mode: "live";

  // Sessão / organização
  listMyOrganizations(userId: string): Promise<(Organization & { role: OrganizationMember["role"] })[]>;
  getProfile(userId: string): Promise<Profile>;

  // Cadastros auxiliares
  listTeam(ctx: Ctx): Promise<TeamMember[]>;
  inviteMember(ctx: Ctx, input: InviteMemberInput): Promise<InviteMemberResult>;
  updateMember(ctx: Ctx, input: UpdateMemberInput): Promise<void>;
  transferMemberConversations(ctx: Ctx, fromUserId: string, toUserId: string | null): Promise<{ moved: number }>;
  setMyAvailability(ctx: Ctx, availability: TeamMember["availability"]): Promise<void>;

  // Configurações da organização
  getSettings(ctx: Ctx): Promise<OrgSettings>;
  saveSettings(ctx: Ctx, patch: Partial<OrgSettings>): Promise<void>;
  saveOrganization(ctx: Ctx, patch: { name: string; timezone: string }): Promise<void>;
  createTag(ctx: Ctx, input: { name: string; color: string }): Promise<void>;
  deleteTag(ctx: Ctx, id: string): Promise<void>;
  listCustomFields(ctx: Ctx): Promise<CustomField[]>;
  createCustomField(ctx: Ctx, input: { label: string; type: CustomField["type"]; options: string[] | null }): Promise<void>;
  deleteCustomField(ctx: Ctx, id: string): Promise<void>;
  createQuickReply(ctx: Ctx, input: { title: string; shortcut: string; category: string; content: string }): Promise<void>;
  deleteQuickReply(ctx: Ctx, id: string): Promise<void>;

  // Plataforma (super admin)
  setOrganizationStatus(ctx: Ctx, organizationId: string, status: "active" | "suspended"): Promise<void>;
  createOrganization(ctx: Ctx, input: NewOrganizationInput): Promise<{ id: string; name: string }>;
  listDepartments(ctx: Ctx): Promise<Department[]>;
  listTags(ctx: Ctx): Promise<Tag[]>;
  listConnections(ctx: Ctx): Promise<Connection[]>;
  listQuickReplies(ctx: Ctx): Promise<QuickReply[]>;
  listIntegrations(ctx: Ctx): Promise<Integration[]>;

  // Atendimento
  listConversations(ctx: Ctx, f: InboxFilters): Promise<{ items: ConversationView[]; counts: Record<InboxTab, number> }>;
  getConversation(ctx: Ctx, id: string): Promise<ConversationView>;
  listMessages(ctx: Ctx, conversationId: string, opts: { before?: string; limit: number }): Promise<{ items: Message[]; hasMore: boolean }>;
  getMediaLink(ctx: Ctx, messageId: string): Promise<MediaLink>;
  sendMessage(ctx: Ctx, input: SendMessageInput): Promise<Message>;
  addInternalNote(ctx: Ctx, conversationId: string, content: string): Promise<Message>;
  markAsRead(ctx: Ctx, conversationId: string): Promise<void>;
  listHandlingEvents(ctx: Ctx, conversationId: string): Promise<HandlingEvent[]>;
  takeover(ctx: Ctx, conversationId: string): Promise<void>;
  releaseToAi(ctx: Ctx, conversationId: string): Promise<void>;
  transfer(ctx: Ctx, conversationId: string, target: { userId?: string | null; departmentId?: string | null }): Promise<void>;
  setPriority(ctx: Ctx, conversationId: string, priority: Priority): Promise<void>;
  closeConversation(ctx: Ctx, conversationId: string): Promise<void>;
  reopenConversation(ctx: Ctx, conversationId: string): Promise<void>;
  toggleMute(ctx: Ctx, conversationId: string): Promise<void>;

  // Contatos
  listContacts(ctx: Ctx, q: ContactQuery): Promise<Page<ContactListItem>>;
  getContact(ctx: Ctx, id: string): Promise<Contact>;
  createContact(ctx: Ctx, input: Pick<Contact, "name" | "phone" | "email" | "company"> & { source: string; tag_ids: string[] }): Promise<Contact>;
  updateContact(ctx: Ctx, id: string, patch: Partial<Contact>): Promise<Contact>;
  mergeContacts(ctx: Ctx, keepId: string, removeId: string): Promise<void>;
  listNotes(ctx: Ctx, contactId: string): Promise<(Note & { author_name: string })[]>;
  addNote(ctx: Ctx, contactId: string, content: string): Promise<void>;
  listActivities(ctx: Ctx, filter: { contactId?: string; opportunityId?: string; limit?: number }): Promise<Activity[]>;
  listContactConversations(ctx: Ctx, contactId: string): Promise<Conversation[]>;

  // CRM
  listPipelines(ctx: Ctx): Promise<Pipeline[]>;
  listStages(ctx: Ctx, pipelineId: string): Promise<Stage[]>;
  listOpportunities(ctx: Ctx, pipelineId: string): Promise<(Opportunity & { contact: Contact })[]>;
  listContactOpportunities(ctx: Ctx, contactId: string): Promise<Opportunity[]>;
  moveOpportunity(ctx: Ctx, id: string, stageId: string, position: number, extra?: { lost_reason?: string }): Promise<Opportunity>;
  updateOpportunity(ctx: Ctx, id: string, patch: Partial<Opportunity>): Promise<Opportunity>;
  createOpportunity(ctx: Ctx, input: { contact_id: string; pipeline_id: string; stage_id: string; title: string; estimated_value: number }): Promise<Opportunity>;
  saveStages(ctx: Ctx, pipelineId: string, stages: Pick<Stage, "id" | "name" | "color" | "position" | "kind">[]): Promise<void>;

  // Tarefas e follow-ups
  listTasks(ctx: Ctx): Promise<Task[]>;
  createTask(ctx: Ctx, input: Omit<Task, "id" | "organization_id" | "status" | "created_at" | "completed_at">): Promise<Task>;
  setTaskStatus(ctx: Ctx, id: string, done: boolean): Promise<void>;
  listFollowups(ctx: Ctx): Promise<Followup[]>;
  createFollowup(ctx: Ctx, input: Pick<Followup, "contact_id" | "type" | "reason" | "planned_message" | "scheduled_at" | "assigned_user_id">): Promise<Followup>;
  updateFollowup(ctx: Ctx, id: string, action: { status?: FollowupStatus; scheduled_at?: string; assigned_user_id?: string | null }): Promise<void>;

  // IA e automações
  listAgents(ctx: Ctx): Promise<Agent[]>;
  getAgent(ctx: Ctx, id: string): Promise<Agent>;
  listAutomations(ctx: Ctx): Promise<Automation[]>;

  // Indicadores
  getDashboard(ctx: Ctx, range: DateRange, filters?: DashboardFilters): Promise<DashboardData>;

  // Administração da plataforma (somente profiles.is_platform_admin, validado por RLS)
  getPlatformOverview(): Promise<PlatformOverview>;

  // Notificações
  listNotifications(ctx: Ctx): Promise<AppNotification[]>;
  markNotificationsRead(ctx: Ctx, ids: string[] | "all"): Promise<void>;

  // Realtime
  subscribe(orgId: string, handler: (e: RealtimeEvent) => void): () => void;
}
