/**
 * Repositório LIVE — Supabase (leitura com RLS) + crm-gateway (comandos).
 *
 * Leitura das entidades e comandos de atendimento mapeados para o schema de
 * supabase/migrations. Métodos ainda não ligados lançam NOT_IMPLEMENTED — a
 * interface exibe o erro em vez de simular (docs/DEPLOYMENT.md).
 */
import { GatewayError } from "@/types/api";
import type { Agent, Automation, Connection, Contact, Department, Conversation, HandlingEvent, Message, Note, Organization, Profile, RoleKey, Stage } from "@/types/domain";
import type { BusinessHours, ContactListItem, CrmRepository, Ctx, ConversationView, InviteMemberResult, MediaLink } from "../repository";
import { computeDashboard } from "../analytics";
import { callGateway } from "./gateway";
import { supabase } from "./supabase-client";

const notImplemented = (what: string) => () => {
  throw new GatewayError("NOT_IMPLEMENTED", `${what} ainda não está disponível no ambiente real.`);
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
/** Mensagens das exceções levantadas pelas funções do banco (raise exception 'CÓDIGO'). */
const DB_CODES: Record<string, string> = {
  FORBIDDEN: "Você não tem permissão para esta ação.",
  NOT_FOUND: "Registro não encontrado.",
  CONFLICT: "Este registro foi alterado por outra pessoa. Atualize a página e tente de novo.",
  NO_AGENT: "Esta conexão não tem um agente de IA configurado.",
};

/**
 * Converte erros do banco em mensagens para o usuário. O texto técnico vai só para o console,
 * nunca para a tela (link com ID inválido, registro removido etc.).
 */
export function dbError(error: { message: string; code?: string }): GatewayError {
  console.error("[db]", error.code, error.message);
  if (error.code === "PGRST116" || error.code === "22P02") return new GatewayError("NOT_FOUND", "Registro não encontrado. Ele pode ter sido removido ou o link está incorreto.");
  if (DB_CODES[error.message]) return new GatewayError(error.message, DB_CODES[error.message]!);
  if (error.message.startsWith("STAGE_IN_USE:")) return new GatewayError("STAGE_IN_USE", `Mova as oportunidades antes de remover a etapa: ${error.message.slice(13)}.`);
  if (error.message === "INVALID_PAYLOAD") return new GatewayError("INVALID_PAYLOAD", "Dados inválidos. Revise os campos e tente de novo.");
  if (error.code === "42501") return new GatewayError("FORBIDDEN", DB_CODES.FORBIDDEN!);
  if (error.code === "23505") return new GatewayError("DUPLICATE", "Já existe um registro com esses dados.");
  if (error.code === "23514" || error.code === "23502") return new GatewayError("INVALID_PAYLOAD", "Dados inválidos. Revise os campos e tente de novo.");
  return new GatewayError("DB_ERROR", "Não foi possível concluir a operação. Tente novamente.");
}

async function q<T = any>(p: PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw dbError(error);
  return data as T;
}

const db = () => supabase();
const org = (ctx: Ctx) => ctx.orgId;

/**
 * No banco, as etiquetas ficam em crm_contato_tags (não há coluna tag_ids) e
 * campos personalizados em crm_valores_campos. As telas esperam o formato de
 * Contact, então toda leitura de contato passa por aqui.
 */
const CONTACT = "*, tags:crm_contato_tags(tag_id)";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toContact(row: any): Contact {
  if (!row) return row;
  const { tags, ...rest } = row;
  const source = rest.source && typeof rest.source === "object" ? rest.source : {};
  return {
    ...rest,
    tag_ids: Array.isArray(tags) ? tags.map((t: { tag_id: string }) => t.tag_id) : (rest.tag_ids ?? []),
    custom_fields: rest.custom_fields ?? {},
    source: { ...source, source: source.source ?? "Não informado" },
  };
}
/** Nome para exibir: perfis sem nome usam o início do e-mail (evita "?", "Olá, ." e opções em branco). */
export function displayName(p: { full_name?: string | null; email?: string | null } | null | undefined): string {
  const name = p?.full_name?.trim();
  if (name) return name;
  return p?.email?.split("@")[0] || "Usuário";
}
function named<T extends { full_name?: string | null; email?: string | null }>(p: T): T {
  return p ? { ...p, full_name: displayName(p) } : p;
}

/**
 * Texto digitado pelo usuário dentro de um filtro .or() do PostgREST.
 * Entre aspas, vírgula e parênteses não quebram a expressão; % e _ viram literais.
 */
function ilikeValue(text: string) {
  const literal = text.replace(/[\\%_]/g, (c) => "\\" + c);
  return `"*${literal.replace(/[\\"]/g, (c) => "\\" + c)}*"`;
}
function contactSearchFilter(search: string) {
  const s = search.trim().slice(0, 100);
  const parts = [`name.ilike.${ilikeValue(s)}`, `email.ilike.${ilikeValue(s)}`, `company.ilike.${ilikeValue(s)}`];
  const digits = s.replace(/\D/g, "");
  if (digits.length >= 3) parts.push(`phone.ilike.${ilikeValue(digits)}`);
  return parts.join(",");
}
async function contactIdsMatching(orgId: string, search: string): Promise<string[]> {
  const rows = await q<{ id: string }[]>(db().from("crm_contatos").select("id").eq("organization_id", orgId).or(contactSearchFilter(search)).limit(300));
  return rows.map((r) => r.id);
}
async function contactIdsWithTag(orgId: string, tagId: string): Promise<string[]> {
  const rows = await q<{ contact_id: string }[]>(db().from("crm_contato_tags").select("contact_id").eq("organization_id", orgId).eq("tag_id", tagId).limit(1000));
  return rows.map((r) => r.contact_id);
}
async function contactIdsInStage(orgId: string, stageId: string): Promise<string[]> {
  const rows = await q<{ contact_id: string }[]>(db().from("crm_oportunidades").select("contact_id").eq("organization_id", orgId).eq("stage_id", stageId).limit(1000));
  return [...new Set(rows.map((r) => r.contact_id))];
}
/** Interseção de listas de ids; null = sem restrição. */
function narrow(current: string[] | null, next: string[]): string[] {
  return current ? current.filter((id) => next.includes(id)) : next;
}
const MAX_OUTBOUND_BYTES = 16 * 1024 * 1024;
const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

/** Conta linhas sem trazê-las (HEAD + count). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function countRows(table: string, filter: (b: any) => any): Promise<number> {
  // No supabase-js os filtros (.eq, .in…) só existem depois do .select().
  const { count, error } = await filter(db().from(table).select("id", { count: "exact", head: true }));
  if (error) throw dbError(error);
  return count ?? 0;
}

/**
 * crm_agentes não guarda base de conhecimento (fica no vetor do n8n) nem
 * indicadores: as métricas são calculadas a partir das conversas e oportunidades.
 */
async function withAgentStats(orgId: string, agents: Agent[]): Promise<Agent[]> {
  if (!agents.length) return agents;
  const since7d = new Date(Date.now() - 7 * 864e5).toISOString();
  const stages = await q<{ id: string; name: string; position: number; kind: string }[]>(
    db().from("crm_etapas").select("id,name,position,kind").eq("organization_id", orgId),
  );
  const qualifiedPos = stages.find((x) => x.name === "Lead qualificado")?.position ?? 3;
  const qualifiedIds = stages.filter((x) => x.kind === "won" || (x.kind !== "lost" && x.position >= qualifiedPos)).map((x) => x.id);
  const forwardedIds = stages.filter((x) => x.name === "Encaminhado ao especialista").map((x) => x.id);
  const [qualified, forwarded, aiDisabled, failures] = await Promise.all([
    qualifiedIds.length ? countRows("crm_oportunidades", (b) => b.eq("organization_id", orgId).in("stage_id", qualifiedIds)) : 0,
    forwardedIds.length ? countRows("crm_oportunidades", (b) => b.eq("organization_id", orgId).in("stage_id", forwardedIds)) : 0,
    countRows("crm_contatos", (b) => b.eq("organization_id", orgId).eq("ai_enabled", false)),
    countRows("crm_mensagens", (b) => b.eq("organization_id", orgId).eq("sender_type", "ai").eq("status", "failed").gte("created_at", since7d)),
  ]);
  return Promise.all(
    agents.map(async (a) => {
      const [active, handled] = await Promise.all([
        countRows("crm_conversas", (b) => b.eq("organization_id", orgId).eq("agent_id", a.id).eq("handling_mode", "ai").neq("status", "resolved")),
        countRows("crm_conversas", (b) => b.eq("organization_id", orgId).eq("agent_id", a.id)),
      ]);
      return {
        ...a,
        capabilities: a.capabilities ?? ({} as Agent["capabilities"]),
        knowledge_base: a.knowledge_base ?? [],
        stats: { active_conversations: active, handled_total: handled, qualified_leads: qualified, forwarded_to_specialist: forwarded, failures_7d: failures, contacts_ai_disabled: aiDisabled },
      };
    }),
  );
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const withContact = <T extends { contact?: any }>(row: T): T => (row && row.contact ? { ...row, contact: toContact(row.contact) } : row);

export const liveRepository: CrmRepository = {
  mode: "live",

  async listMyOrganizations(userId) {
    const rows = await q<{ role: string; organizations: object }[]>(
      db().from("organization_members").select("role, organizations(*)").eq("user_id", userId).eq("active", true),
    );
    return rows.map((r) => ({ ...(r.organizations as Organization), role: r.role as RoleKey }));
  },
  async getProfile(userId) {
    return named(await q<Profile>(db().from("profiles").select("*").eq("id", userId).single()));
  },

  async listTeam(ctx) {
    const rows = await q<{ profile: Profile }[]>(db().from("v_team_members").select("*").eq("organization_id", org(ctx)));
    return rows.map((m) => ({ ...m, profile: named(m.profile) })) as never;
  },
  async inviteMember(ctx, input) {
    return callGateway<InviteMemberResult>("invite-user", { ...input }, org(ctx));
  },
  async updateMember(ctx, input) {
    await callGateway("update-member", { ...input }, org(ctx));
  },
  async transferMemberConversations(ctx, fromUserId, toUserId) {
    return callGateway<{ moved: number }>("transfer-conversations", { from_user_id: fromUserId, to_user_id: toUserId }, org(ctx));
  },
  async setMyAvailability(ctx, availability) {
    await q(db().rpc("crm_set_my_availability", { p_org: org(ctx), p_availability: availability }));
  },

  async getSettings(ctx) {
    const row = await q<{ business_hours: BusinessHours | null; retention_months: number } | null>(
      db().from("crm_configuracoes").select("business_hours, retention_months").eq("organization_id", org(ctx)).maybeSingle(),
    );
    return { business_hours: row?.business_hours ?? {}, retention_months: row?.retention_months ?? 24 };
  },
  async saveSettings(ctx, patch) {
    await q(db().from("crm_configuracoes").update({ ...patch, updated_at: new Date().toISOString() }).eq("organization_id", org(ctx)).select("organization_id").single());
  },
  async saveOrganization(ctx, patch) {
    await q(db().from("organizations").update({ name: patch.name.trim(), timezone: patch.timezone.trim() }).eq("id", org(ctx)).select("id").single());
  },
  async createTag(ctx, input) {
    await q(db().from("crm_tags").insert({ organization_id: org(ctx), name: input.name.trim(), color: input.color }));
  },
  async deleteTag(ctx, id) {
    await q(db().from("crm_tags").delete().eq("organization_id", org(ctx)).eq("id", id));
  },
  async listCustomFields(ctx) {
    return q(db().from("crm_campos_personalizados").select("id, entity, key, label, type, options, position").eq("organization_id", org(ctx)).order("position"));
  },
  async createCustomField(ctx, input) {
    const existing = await q<{ key: string; position: number }[]>(db().from("crm_campos_personalizados").select("key, position").eq("organization_id", org(ctx)));
    const base = input.label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "campo";
    let key = base;
    for (let i = 2; existing.some((f) => f.key === key); i++) key = `${base}_${i}`;
    const position = existing.reduce((m, f) => Math.max(m, f.position + 1), 0);
    await q(db().from("crm_campos_personalizados").insert({ organization_id: org(ctx), entity: "contact", key, label: input.label.trim(), type: input.type, options: input.options, position }));
  },
  async deleteCustomField(ctx, id) {
    await q(db().from("crm_campos_personalizados").delete().eq("organization_id", org(ctx)).eq("id", id));
  },
  async createQuickReply(ctx, input) {
    await q(db().from("crm_respostas_rapidas").insert({ organization_id: org(ctx), created_by: ctx.userId, visibility: "organization", title: input.title.trim(), shortcut: input.shortcut.trim().replace(/^\//, ""), category: input.category.trim() || "Geral", content: input.content.trim() }));
  },
  async deleteQuickReply(ctx, id) {
    await q(db().from("crm_respostas_rapidas").delete().eq("organization_id", org(ctx)).eq("id", id));
  },
  async setOrganizationStatus(ctx, organizationId, status) {
    await callGateway("set-organization-status", { target_organization_id: organizationId, status }, org(ctx));
  },
  async createOrganization(ctx, input) {
    return callGateway<{ id: string; name: string }>("create-organization", { ...input }, org(ctx));
  },
  async listDepartments(ctx) {
    // Membros ficam em organization_members.department_ids e agentes em crm_agentes.department_id.
    const [deps, members, agents] = await Promise.all([
      q<Department[]>(db().from("crm_departamentos").select("*").eq("organization_id", org(ctx))),
      q<{ id: string; department_ids: string[] | null }[]>(db().from("organization_members").select("id, department_ids").eq("organization_id", org(ctx))),
      q<{ id: string; department_id: string | null }[]>(db().from("crm_agentes").select("id, department_id").eq("organization_id", org(ctx))),
    ]);
    return deps.map((d) => ({
      ...d,
      member_ids: members.filter((m) => (m.department_ids ?? []).includes(d.id)).map((m) => m.id),
      agent_ids: agents.filter((a) => a.department_id === d.id).map((a) => a.id),
    }));
  },
  async listTags(ctx) {
    return q(db().from("crm_tags").select("*").eq("organization_id", org(ctx)).order("name"));
  },
  async listConnections(ctx) {
    return q(db().from("crm_conexoes").select("*").eq("organization_id", org(ctx)));
  },
  async listQuickReplies(ctx) {
    return q(db().from("crm_respostas_rapidas").select("*").eq("organization_id", org(ctx)));
  },
  async listIntegrations(ctx) {
    return q(db().from("crm_integracoes").select("key,name,description,category,status,last_checked_at,note").eq("organization_id", org(ctx)));
  },

  async listConversations(ctx, f) {
    const countsP = q<Record<string, number>>(db().rpc("crm_inbox_counts", { p_org: org(ctx) }));
    // Busca, etiqueta e etapa são do contato: resolvemos os contatos primeiro e filtramos as conversas por eles.
    let ids: string[] | null = null;
    if (f.search?.trim()) ids = narrow(ids, await contactIdsMatching(org(ctx), f.search));
    if (f.tagId) ids = narrow(ids, await contactIdsWithTag(org(ctx), f.tagId));
    if (f.stageId) ids = narrow(ids, await contactIdsInStage(org(ctx), f.stageId));
    if (ids && !ids.length) return { items: [], counts: (await countsP) as never };
    let query = db().from("crm_conversas").select(`*, contact:crm_contatos(${CONTACT})`).eq("organization_id", org(ctx)).limit(200);
    if (ids) query = query.in("contact_id", ids.slice(0, 300));
    if (f.tab === "resolved") query = query.eq("status", "resolved");
    else query = query.neq("status", "resolved");
    if (f.tab === "mine") query = query.eq("assigned_user_id", ctx.userId);
    if (f.tab === "ai") query = query.eq("handling_mode", "ai");
    // Mesma regra do Dashboard: conversa aberta cuja última mensagem é do contato.
    if (f.tab === "waiting") query = query.neq("status", "resolved").eq("last_message_sender", "contact");
    if (f.tab === "unassigned") query = query.is("assigned_user_id", null).neq("handling_mode", "ai");
    if (f.departmentId) query = query.eq("department_id", f.departmentId);
    if (f.assigneeId) query = query.eq("assigned_user_id", f.assigneeId);
    if (f.priority) query = query.eq("priority", f.priority);
    if (f.unreadOnly) query = query.gt("unread_count", 0);
    if (f.unansweredOnly) query = query.eq("last_message_sender", "contact");
    query = query.order("last_message_at", { ascending: f.sort === "oldest" });
    const items = (await q<ConversationView[]>(query)).map(withContact);
    if (f.sort === "priority") {
      items.sort((a, b) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) || b.last_message_at.localeCompare(a.last_message_at));
    } else if (f.sort === "waiting") {
      // Quem está esperando resposta (última mensagem do cliente) primeiro, há mais tempo no topo.
      const waiting = (c: ConversationView) => (c.last_message_sender === "contact" ? 0 : 1);
      items.sort((a, b) => waiting(a) - waiting(b) || (waiting(a) === 0 ? a.last_message_at.localeCompare(b.last_message_at) : b.last_message_at.localeCompare(a.last_message_at)));
    }
    return { items, counts: (await countsP) as never };
  },
  async getConversation(ctx, id) {
    return withContact(await q<ConversationView>(db().from("crm_conversas").select(`*, contact:crm_contatos(${CONTACT})`).eq("organization_id", org(ctx)).eq("id", id).single()));
  },
  async listMessages(ctx, conversationId, { before, limit }) {
    let query = db().from("crm_mensagens").select("*").eq("organization_id", org(ctx)).eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(limit + 1);
    if (before) query = query.lt("created_at", before);
    const rows = await q<Message[]>(query);
    // Nome do atendente nas bolhas: o banco guarda só sender_id.
    const ids = [...new Set(rows.filter((m) => m.sender_type === "human" && m.sender_id).map((m) => m.sender_id as string))];
    if (ids.length) {
      const people = await q<{ id: string; full_name: string | null; email: string | null }[]>(db().from("profiles").select("id, full_name, email").in("id", ids));
      const names = new Map(people.map((p) => [p.id, displayName(p)]));
      for (const m of rows) if (m.sender_type === "human" && m.sender_id) m.sender_name = names.get(m.sender_id) ?? m.sender_name ?? null;
    }
    return { items: rows.slice(0, limit).reverse(), hasMore: rows.length > limit };
  },
  async getMediaLink(ctx, messageId) {
    return callGateway<MediaLink>("get-media", { message_id: messageId }, org(ctx));
  },
  async sendMessage(ctx, input) {
    if (input.message_type === "text") return callGateway<Message>("send-message", { ...input }, org(ctx));
    // Anexo ou áudio: o arquivo vai primeiro para o Storage privado (pasta da organização e da conversa);
    // o servidor confere o caminho e gera um link temporário só para o WhatsApp baixar.
    const m = input.media;
    if (!m?.url) throw new GatewayError("INVALID_PAYLOAD", "Arquivo ausente.");
    if (m.size > MAX_OUTBOUND_BYTES) throw new GatewayError("MEDIA_TOO_LARGE", "Arquivo maior que 16 MB.");
    const blob = await fetch(m.url).then((r) => r.blob());
    const mimetype = m.mimetype || blob.type || "application/octet-stream";
    const ext = (m.filename.includes(".") ? m.filename.split(".").pop() : mimetype.split("/")[1]?.split(";")[0])?.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin";
    const path = `${org(ctx)}/outbound/${input.conversation_id}/${input.client_message_id}.${ext}`;
    const { error } = await db().storage.from("crm-media").upload(path, blob, { contentType: mimetype, upsert: false });
    // Reenvio da mesma mensagem: o arquivo já está lá.
    if (error && !/exists|duplicate/i.test(error.message)) throw new GatewayError("UPLOAD_FAILED", "Não foi possível enviar o arquivo. Tente de novo.");
    return callGateway<Message>(
      "send-media",
      {
        conversation_id: input.conversation_id,
        client_message_id: input.client_message_id,
        message_type: input.message_type,
        content: input.content,
        quoted_message_id: input.quoted_message_id ?? null,
        media: { path, mimetype, filename: m.filename, size: blob.size },
      },
      org(ctx),
    );
  },
  async addInternalNote(ctx, conversationId, content) {
    // Notas internas são gravadas apenas no banco — nunca passam pelo WhatsApp.
    return q(db().rpc("crm_add_internal_note", { p_org: org(ctx), p_conversation: conversationId, p_content: content }));
  },
  async markAsRead(ctx, conversationId) {
    await callGateway("mark-as-read", { conversation_id: conversationId }, org(ctx));
  },
  async listHandlingEvents(ctx, conversationId) {
    return q<HandlingEvent[]>(
      db()
        .from("crm_eventos_atendimento")
        .select("id, type, actor_type, actor_id, from_state, to_state, created_at")
        .eq("organization_id", org(ctx))
        .eq("conversation_id", conversationId)
        .in("type", ["takeover", "release_ai", "transfer", "ai_handoff"])
        .order("created_at", { ascending: false })
        .limit(50),
    );
  },
  async takeover(ctx, conversationId) {
    await callGateway("takeover", { conversation_id: conversationId }, org(ctx));
  },
  async releaseToAi(ctx, conversationId) {
    await callGateway("release-ai", { conversation_id: conversationId }, org(ctx));
  },
  async transfer(ctx, conversationId, target) {
    await callGateway("transfer", { conversation_id: conversationId, target_user_id: target.userId ?? null, target_department_id: target.departmentId ?? null }, org(ctx));
  },
  async setPriority(ctx, conversationId, priority) {
    await q(db().from("crm_conversas").update({ priority }).eq("organization_id", org(ctx)).eq("id", conversationId));
  },
  async closeConversation(ctx, conversationId) {
    await callGateway("close-conversation", { conversation_id: conversationId }, org(ctx));
  },
  async reopenConversation(ctx, conversationId) {
    await callGateway("reopen-conversation", { conversation_id: conversationId }, org(ctx));
  },
  toggleMute: notImplemented("Silenciar conversa"),

  async listContacts(ctx, cq) {
    let query = db().from("crm_contatos").select(CONTACT, { count: "exact" }).eq("organization_id", org(ctx));
    if (cq.search?.trim()) query = query.or(contactSearchFilter(cq.search));
    if (cq.tagId) {
      const ids = await contactIdsWithTag(org(ctx), cq.tagId);
      if (!ids.length) return { items: [], total: 0 };
      query = query.in("id", ids);
    }
    if (cq.source) query = cq.source === "Não informado" ? query.is("source->>source", null) : query.eq("source->>source", cq.source);
    if (cq.assigneeId) query = cq.assigneeId === "none" ? query.is("assigned_user_id", null) : query.eq("assigned_user_id", cq.assigneeId);
    if (cq.aiStatus) query = query.eq("ai_enabled", cq.aiStatus === "on");
    query = query.order(cq.sort.field, { ascending: cq.sort.dir === "asc" }).range((cq.page - 1) * cq.pageSize, cq.page * cq.pageSize - 1);
    const { data, error, count } = await query;
    if (error) throw dbError(error);
    const items = (data ?? []).map(toContact) as ContactListItem[];
    // Coluna "Etapa": etapa da oportunidade em aberto mais recente de cada contato.
    if (items.length) {
      const opps = await q<{ contact_id: string; stage: Stage | null }[]>(
        db().from("crm_oportunidades").select("contact_id, stage:crm_etapas(*)").eq("organization_id", org(ctx)).in("contact_id", items.map((c) => c.id)).order("updated_at", { ascending: false }),
      );
      for (const c of items) c.stage = opps.find((o) => o.contact_id === c.id)?.stage ?? null;
    }
    return { items, total: count ?? 0 };
  },
  async getContact(ctx, id) {
    return toContact(await q(db().from("crm_contatos").select(CONTACT).eq("organization_id", org(ctx)).eq("id", id).single()));
  },
  async createContact(ctx, input) {
    return callGateway("create-lead", input as never, org(ctx));
  },
  async updateContact(ctx, id, patch) {
    return callGateway("update-lead", { contact_id: id, patch }, org(ctx));
  },
  mergeContacts: notImplemented("Mesclagem de contatos"),
  async listNotes(ctx, contactId) {
    const rows = await q<(Note & { author: { full_name: string | null; email: string | null } | null })[]>(
      db().from("crm_notas").select("*, author:profiles!crm_notas_author_profile_fkey(full_name, email)").eq("organization_id", org(ctx)).eq("contact_id", contactId).order("created_at", { ascending: false }),
    );
    const notes = rows.map(({ author, ...n }) => ({ ...n, source: "contact", author_name: author ? displayName(author) : "Sistema" }));
    // Notas internas escritas no chat também aparecem nas anotações do contato.
    const chat = await q<{ id: string; organization_id: string; contact_id: string; sender_id: string | null; content: string | null; created_at: string }[]>(
      db().from("crm_mensagens").select("id, organization_id, contact_id, sender_id, content, created_at").eq("organization_id", org(ctx)).eq("contact_id", contactId).eq("message_type", "note").order("created_at", { ascending: false }).limit(50),
    );
    const ids = [...new Set(chat.map((m) => m.sender_id).filter(Boolean) as string[])];
    const people = ids.length ? await q<{ id: string; full_name: string | null; email: string | null }[]>(db().from("profiles").select("id, full_name, email").in("id", ids)) : [];
    const names = new Map(people.map((p) => [p.id, displayName(p)]));
    const fromChat = chat.map((m) => ({
      id: m.id, organization_id: m.organization_id, contact_id: m.contact_id, author_id: m.sender_id ?? "", content: m.content ?? "", created_at: m.created_at,
      source: "chat", author_name: (m.sender_id && names.get(m.sender_id)) || "Equipe",
    }));
    return [...notes, ...fromChat].sort((a, b) => b.created_at.localeCompare(a.created_at)) as never;
  },
  async addNote(ctx, contactId, content) {
    await q(db().from("crm_notas").insert({ organization_id: org(ctx), contact_id: contactId, content }));
  },
  async listActivities(ctx, f) {
    let query = db().from("crm_atividades").select("*").eq("organization_id", org(ctx)).order("created_at", { ascending: false }).limit(f.limit ?? 50);
    if (f.contactId) query = query.eq("contact_id", f.contactId);
    if (f.opportunityId) query = query.eq("opportunity_id", f.opportunityId);
    return q(query);
  },
  async listContactConversations(ctx, contactId) {
    return q<Conversation[]>(db().from("crm_conversas").select("*").eq("organization_id", org(ctx)).eq("contact_id", contactId));
  },

  async listPipelines(ctx) {
    return q(db().from("crm_pipelines").select("*").eq("organization_id", org(ctx)));
  },
  async listStages(ctx, pipelineId) {
    return q(db().from("crm_etapas").select("*").eq("organization_id", org(ctx)).eq("pipeline_id", pipelineId).order("position"));
  },
  async listOpportunities(ctx, pipelineId) {
    return (await q<{ contact?: unknown }[]>(db().from("crm_oportunidades").select(`*, contact:crm_contatos(${CONTACT})`).eq("organization_id", org(ctx)).eq("pipeline_id", pipelineId).order("position"))).map(withContact) as never;
  },
  async listContactOpportunities(ctx, contactId) {
    return q(db().from("crm_oportunidades").select("*").eq("organization_id", org(ctx)).eq("contact_id", contactId));
  },
  async moveOpportunity(ctx, id, stageId, position, extra) {
    return callGateway("update-stage", { opportunity_id: id, stage_id: stageId, position, lost_reason: extra?.lost_reason ?? null }, org(ctx));
  },
  async updateOpportunity(ctx, id, patch) {
    return q(db().from("crm_oportunidades").update(patch).eq("organization_id", org(ctx)).eq("id", id).select().single());
  },
  async createOpportunity(ctx, input) {
    return q(db().from("crm_oportunidades").insert({ ...input, organization_id: org(ctx) }).select().single());
  },
  async saveStages(_ctx, pipelineId, stages) {
    const payload = stages.map((s) => ({ id: s.id, name: s.name.trim(), color: s.color, kind: s.kind }));
    return q(db().rpc("crm_save_stages", { p_pipeline: pipelineId, p_stages: payload }));
  },

  async listTasks(ctx) {
    return q(db().from("crm_tarefas").select("*").eq("organization_id", org(ctx)).order("due_at"));
  },
  async createTask(ctx, input) {
    return q(db().from("crm_tarefas").insert({ ...input, organization_id: org(ctx) }).select().single());
  },
  async setTaskStatus(ctx, id, done) {
    await q(db().from("crm_tarefas").update({ status: done ? "done" : "pending", completed_at: done ? new Date().toISOString() : null }).eq("organization_id", org(ctx)).eq("id", id));
  },
  async listFollowups(ctx) {
    return q(db().from("crm_followups").select("*").eq("organization_id", org(ctx)).order("scheduled_at"));
  },
  async createFollowup(ctx, input) {
    return callGateway("schedule-followup", input as never, org(ctx));
  },
  async updateFollowup(ctx, id, action) {
    const map = { cancelled: "cancel-followup", paused: "pause-followup" } as const;
    const act = action.status && action.status in map ? map[action.status as keyof typeof map] : "reschedule-followup";
    await callGateway(act, { followup_id: id, ...action }, org(ctx));
  },

  async listAgents(ctx) {
    return withAgentStats(org(ctx), await q<Agent[]>(db().from("crm_agentes").select("*").eq("organization_id", org(ctx))));
  },
  async getAgent(ctx, id) {
    const [a] = await withAgentStats(org(ctx), [await q<Agent>(db().from("crm_agentes").select("*").eq("organization_id", org(ctx)).eq("id", id).single())]);
    return a!;
  },
  async listAutomations(ctx) {
    // Contadores de execução ainda não são gravados pelo n8n.
    const rows = await q<Automation[]>(db().from("crm_automacoes").select("*").eq("organization_id", org(ctx)));
    return rows.map((r) => ({ ...r, runs_total: r.runs_total ?? 0, failures_total: r.failures_total ?? 0, last_run_at: r.last_run_at ?? null }));
  },

  async getDashboard(ctx, range, filters) {
    // RPC crm_dashboard ainda pendente: busca as linhas (RLS) e calcula no cliente.
    const o = org(ctx);
    const pipe = await q<{ id: string }[]>(db().from("crm_pipelines").select("id").eq("organization_id", o).eq("is_default", true).limit(1));
    const pipeId = pipe[0]?.id;
    const byPipe = <T,>(table: string) =>
      pipeId ? q<T[]>(db().from(table).select("*").eq("organization_id", o).eq("pipeline_id", pipeId)) : Promise.resolve([] as T[]);
    const [contacts, conversations, messages, opportunities, stages, followups, tasks, members, agents, departments] = await Promise.all([
      q(db().from("crm_contatos").select(CONTACT).eq("organization_id", o)).then((r: unknown[]) => r.map(toContact)),
      q(db().from("crm_conversas").select("*").eq("organization_id", o)),
      q(db().from("crm_mensagens").select("*").eq("organization_id", o).gte("created_at", range.from).lte("created_at", range.to).limit(20000)),
      byPipe("crm_oportunidades"),
      byPipe("crm_etapas"),
      q(db().from("crm_followups").select("*").eq("organization_id", o)),
      q(db().from("crm_tarefas").select("*").eq("organization_id", o)),
      q<{ user_id: string }[]>(db().from("organization_members").select("user_id").eq("organization_id", o)),
      q(db().from("crm_agentes").select("*").eq("organization_id", o)),
      q(db().from("crm_departamentos").select("id, name").eq("organization_id", o)),
    ]);
    const ids = members.map((m) => m.user_id);
    const profiles = ids.length ? (await q<Profile[]>(db().from("profiles").select("*").in("id", ids))).map(named) : [];
    return computeDashboard({ contacts, conversations, messages, opportunities, stages, followups, tasks, profiles, agents, departments } as never, range, filters);
  },

  async getPlatformOverview() {
    // Organizações e membros: RLS libera tudo para is_platform_admin().
    // Contagens e conexões: RPC crm_platform_overview (só agregados, valida o super admin no banco).
    const [orgs, members, stats] = await Promise.all([
      q<Organization[]>(db().from("organizations").select("*").order("name")),
      q<{ id: string; user_id: string; organization_id: string; role: RoleKey; active: boolean; profile: Profile | null }[]>(
        db().from("organization_members").select("id, user_id, organization_id, role, active, profile:profiles!organization_members_user_profile_fkey(*)"),
      ),
      q<{ organization_id: string; agents: number; messages: number; conversations: number; connections: Connection[] }[]>(db().rpc("crm_platform_overview")),
    ]);
    const orgRows = orgs.map((o) => {
      const s = stats.find((x) => x.organization_id === o.id);
      return {
        ...o,
        users: members.filter((m) => m.organization_id === o.id && m.role !== "superadmin").length,
        agents: s?.agents ?? 0,
        connections: s?.connections ?? [],
        messages: s?.messages ?? 0,
        conversations: s?.conversations ?? 0,
      };
    });
    const users = members
      .filter((m) => m.role !== "superadmin" && m.profile)
      .map((m) => ({ ...m, profile: named(m.profile!), org: orgs.find((o) => o.id === m.organization_id)?.name ?? "—" }));
    return { orgs: orgRows, users };
  },

  async listNotifications(ctx) {
    return q(db().from("crm_notificacoes").select("*").eq("organization_id", org(ctx)).order("created_at", { ascending: false }).limit(40));
  },
  async markNotificationsRead(ctx, ids) {
    let query = db().from("crm_notificacoes").update({ read: true }).eq("organization_id", org(ctx)).eq("user_id", ctx.userId);
    if (ids !== "all") query = query.in("id", ids);
    await q(query);
  },

  subscribe(orgId, handler) {
    // Uma única inscrição por organização; o RLS do Realtime filtra o que o usuário pode ver.
    const channel = db().channel(`org:${orgId}`);
    const tables = ["crm_mensagens", "crm_conversas", "crm_oportunidades", "crm_notificacoes"] as const;
    tables.forEach((table) =>
      channel.on("postgres_changes" as never, { event: "*", schema: "public", table, filter: `organization_id=eq.${orgId}` }, (p: { eventType: string; new: { id: string; conversation_id?: string }; old: { id: string } }) =>
        handler({ table, type: p.eventType as never, orgId, id: p.new?.id ?? p.old?.id, conversationId: p.new?.conversation_id }),
      ),
    );
    channel.subscribe();
    return () => {
      void db().removeChannel(channel);
    };
  },
};
