// Ações de CRM executadas no próprio gateway (não dependem do n8n):
// conversas (transferir, encerrar, reabrir), contatos (criar, editar),
// funil (mudar etapa) e follow-ups (agendar, pausar, cancelar, reagendar).
//
// O gateway já validou JWT, permissão na organização e rate limit antes de chamar
// estas funções. Aqui usamos o cliente admin, então TODA consulta é filtrada por
// organization_id e todo id vindo do navegador é conferido contra a organização.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

type Json = Record<string, unknown>;
type H = Record<string, string>;
type Reply = { ok: (data: unknown, h: H) => Response; fail: (status: number, code: string, message: string, trace: string, h: H) => Response };

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const str = (v: unknown, max: number) => typeof v === "string" && v.length <= max;
const optStr = (v: unknown, max: number) => v == null || str(v, max);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PRIORITIES = ["low", "normal", "high", "urgent"];
const FOLLOWUP_TYPES = ["manual", "automated", "ai"];
const FOLLOWUP_STATUSES = ["scheduled", "paused", "done", "cancelled"];

/** Mesmo critério do frontend (src/lib/phone.ts): DDI 55 quando vier só DDD + número. */
export function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  const international = trimmed.startsWith("+") || trimmed.startsWith("00");
  let digits = trimmed.replace(/@.*$/, "").replace(/\D/g, "").replace(/^0+/, "");
  if (!international && (digits.length === 10 || digits.length === 11)) digits = "55" + digits;
  return digits;
}

// ─────────────────────────── validadores ───────────────────────────

export function validateTransfer(p: Json): string | null {
  if (!isUuid(p.conversation_id)) return "conversation_id inválido";
  if (p.target_user_id != null && !isUuid(p.target_user_id)) return "Atendente inválido.";
  if (p.target_department_id != null && !isUuid(p.target_department_id)) return "Departamento inválido.";
  return null;
}

export function validateNewLead(p: Json): string | null {
  if (typeof p.name !== "string" || p.name.trim().length < 2 || p.name.length > 120) return "Informe o nome (2 a 120 caracteres).";
  if (typeof p.phone !== "string" || !/^[0-9]{12,15}$/.test(normalizePhone(p.phone))) return "Telefone inválido (inclua o DDD).";
  if (p.email != null && p.email !== "" && (typeof p.email !== "string" || p.email.length > 254 || !EMAIL_RE.test(p.email.trim()))) return "E-mail inválido.";
  if (!optStr(p.company, 120) || !optStr(p.source, 60)) return "Empresa ou origem inválida.";
  if (p.tag_ids != null && (!Array.isArray(p.tag_ids) || p.tag_ids.length > 50 || !p.tag_ids.every(isUuid))) return "Etiquetas inválidas.";
  return null;
}

const LEAD_FIELDS = ["name", "email", "company", "assigned_user_id", "department_id", "priority", "tag_ids"];

export function validateLeadUpdate(p: Json): string | null {
  if (!isUuid(p.contact_id)) return "contact_id inválido";
  const patch = p.patch as Json | undefined;
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return "Alteração inválida.";
  const keys = Object.keys(patch);
  if (!keys.length) return "Nada para alterar.";
  const extra = keys.find((k) => !LEAD_FIELDS.includes(k));
  if (extra) return `Campo não editável: ${extra}.`;
  if ("name" in patch && (typeof patch.name !== "string" || patch.name.trim().length < 1 || patch.name.length > 120)) return "Nome inválido.";
  if ("email" in patch && patch.email != null && patch.email !== "" && (typeof patch.email !== "string" || patch.email.length > 254 || !EMAIL_RE.test(patch.email.trim()))) return "E-mail inválido.";
  if ("company" in patch && !optStr(patch.company, 120)) return "Empresa inválida.";
  if ("assigned_user_id" in patch && patch.assigned_user_id != null && !isUuid(patch.assigned_user_id)) return "Responsável inválido.";
  if ("department_id" in patch && patch.department_id != null && !isUuid(patch.department_id)) return "Departamento inválido.";
  if ("priority" in patch && !PRIORITIES.includes(String(patch.priority))) return "Prioridade inválida.";
  if ("tag_ids" in patch && (!Array.isArray(patch.tag_ids) || patch.tag_ids.length > 50 || !patch.tag_ids.every(isUuid))) return "Etiquetas inválidas.";
  return null;
}

export function validateStage(p: Json): string | null {
  if (!isUuid(p.opportunity_id) || !isUuid(p.stage_id)) return "payload inválido";
  if (p.position != null && (typeof p.position !== "number" || !Number.isInteger(p.position) || p.position < 0)) return "Posição inválida.";
  if (p.expected_version != null && (typeof p.expected_version !== "number" || !Number.isInteger(p.expected_version))) return "Versão inválida.";
  if (p.lost_reason != null && (typeof p.lost_reason !== "string" || !p.lost_reason.trim() || p.lost_reason.length > 500)) return "Motivo da perda inválido.";
  return null;
}

const validDate = (v: unknown) => typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v));

export function validateNewFollowup(p: Json): string | null {
  if (!isUuid(p.contact_id)) return "Contato inválido.";
  if (!validDate(p.scheduled_at)) return "Data inválida.";
  if (!FOLLOWUP_TYPES.includes(String(p.type))) return "Tipo inválido.";
  if (typeof p.reason !== "string" || !p.reason.trim() || p.reason.length > 200) return "Informe o motivo (até 200 caracteres).";
  if (!optStr(p.planned_message, 2000)) return "Mensagem muito longa (até 2000 caracteres).";
  if (p.assigned_user_id != null && !isUuid(p.assigned_user_id)) return "Responsável inválido.";
  return null;
}

export function validateFollowupUpdate(p: Json): string | null {
  if (!isUuid(p.followup_id)) return "followup_id inválido";
  if (p.status != null && !FOLLOWUP_STATUSES.includes(String(p.status))) return "Status inválido.";
  if (p.scheduled_at != null && !validDate(p.scheduled_at)) return "Data inválida.";
  if (p.assigned_user_id != null && !isUuid(p.assigned_user_id)) return "Responsável inválido.";
  if (p.status == null && p.scheduled_at == null && !("assigned_user_id" in p)) return "Nada para alterar.";
  return null;
}

// ─────────────────────────── utilitários ───────────────────────────

async function actorName(admin: SupabaseClient, userId: string): Promise<string> {
  const { data } = await admin.from("profiles").select("full_name, email").eq("id", userId).maybeSingle();
  return (data?.full_name as string | null)?.trim() || (data?.email as string | null)?.split("@")[0] || "Atendente";
}

async function activeMember(admin: SupabaseClient, orgId: string, userId: string) {
  const { data } = await admin.from("organization_members").select("user_id").eq("organization_id", orgId).eq("user_id", userId).eq("active", true).maybeSingle();
  return !!data;
}

async function departmentName(admin: SupabaseClient, orgId: string, id: string): Promise<string | null> {
  const { data } = await admin.from("crm_departamentos").select("name").eq("organization_id", orgId).eq("id", id).maybeSingle();
  return (data?.name as string | undefined) ?? null;
}

async function activity(admin: SupabaseClient, row: { orgId: string; actorId: string; actor: string; type: string; description: string; contactId?: string | null; opportunityId?: string | null; conversationId?: string | null }) {
  await admin.from("crm_atividades").insert({
    organization_id: row.orgId,
    contact_id: row.contactId ?? null,
    opportunity_id: row.opportunityId ?? null,
    conversation_id: row.conversationId ?? null,
    actor_type: "user",
    actor_id: row.actorId,
    actor_name: row.actor,
    type: row.type,
    description: row.description,
  });
}

/** Linha de evento na conversa ("Fulano transferiu…") + histórico de atendimento. */
async function conversationEvent(admin: SupabaseClient, conv: Json, a: { actorId: string; type: string; from: Json; to: Json; text: string; trace: string }) {
  await admin.from("crm_eventos_atendimento").insert({
    organization_id: conv.organization_id, conversation_id: conv.id, type: a.type, actor_type: "user", actor_id: a.actorId, from_state: a.from, to_state: a.to, trace_id: a.trace,
  });
  await admin.from("crm_mensagens").insert({
    organization_id: conv.organization_id, conversation_id: conv.id, contact_id: conv.contact_id, direction: "outbound", sender_type: "system", sender_id: a.actorId, message_type: "event", content: a.text, status: "sent",
  });
  // Também no histórico de atividades do contato.
  await activity(admin, {
    orgId: String(conv.organization_id), actorId: a.actorId, actor: await actorName(admin, a.actorId), type: a.type, description: a.text,
    contactId: (conv.contact_id as string) ?? null, conversationId: String(conv.id),
  });
}

const CONTACT_SELECT = "*, tags:crm_contato_tags(tag_id)";
function contactOut(row: Json | null) {
  if (!row) return null;
  const { tags, ...rest } = row as Json & { tags?: { tag_id: string }[] };
  return { ...rest, tag_ids: (tags ?? []).map((t) => t.tag_id) };
}

/** Confere que todas as etiquetas são da organização. */
async function tagsInOrg(admin: SupabaseClient, orgId: string, ids: string[]) {
  if (!ids.length) return true;
  const { data } = await admin.from("crm_tags").select("id").eq("organization_id", orgId).in("id", ids);
  return (data ?? []).length === new Set(ids).size;
}

/** Próximo follow-up ativo do contato (mostrado na lista de contatos). */
async function refreshNextFollowup(admin: SupabaseClient, orgId: string, contactId: string) {
  const { data } = await admin
    .from("crm_followups")
    .select("scheduled_at")
    .eq("organization_id", orgId)
    .eq("contact_id", contactId)
    .in("status", ["pending", "scheduled"])
    .order("scheduled_at")
    .limit(1)
    .maybeSingle();
  await admin.from("crm_contatos").update({ next_followup_at: data?.scheduled_at ?? null }).eq("organization_id", orgId).eq("id", contactId);
}

// ─────────────────────────── conversas ───────────────────────────

export async function transferConversation(admin: SupabaseClient, r: Reply, a: { orgId: string; actorId: string; conv: Json; payload: Json; trace: string; h: H }) {
  const { orgId, actorId, conv, payload, trace, h } = a;
  const toUser = isUuid(payload.target_user_id) ? payload.target_user_id : null;
  const toDep = isUuid(payload.target_department_id) ? payload.target_department_id : null;
  if (toUser && !(await activeMember(admin, orgId, toUser))) return r.fail(422, "INVALID_TARGET", "O atendente escolhido não está ativo nesta organização.", trace, h);
  const depName = toDep ? await departmentName(admin, orgId, toDep) : null;
  if (toDep && !depName) return r.fail(422, "INVALID_TARGET", "Departamento não encontrado.", trace, h);

  // Transferir é passar para a equipe: com atendente ou na fila, a IA para de responder.
  // Só "Devolver à IA" a reativa.
  const mode = toUser ? "human" : "unassigned";
  const next = { assigned_user_id: toUser, department_id: toDep ?? conv.department_id ?? null, handling_mode: mode };
  const { data, error } = await admin
    .from("crm_conversas")
    .update({ ...next, agent_id: null, handling_version: Number(conv.handling_version) + 1 })
    .eq("organization_id", orgId)
    .eq("id", conv.id)
    .eq("handling_version", conv.handling_version)
    .select("*")
    .maybeSingle();
  if (error) return r.fail(500, "UPDATE_FAILED", "Não foi possível transferir.", trace, h);
  if (!data) return r.fail(409, "STATE_CONFLICT", "A conversa foi alterada por outra pessoa. Atualize e tente de novo.", trace, h);

  const actor = await actorName(admin, actorId);
  const target = toUser ? (toUser === actorId ? "si mesmo" : await actorName(admin, toUser)) : null;
  const text = target
    ? `${actor} transferiu o atendimento para ${target}${depName ? ` (${depName})` : ""}.`
    : `${actor} devolveu o atendimento para a fila${depName ? ` de ${depName}` : ""}.`;
  await conversationEvent(admin, conv, {
    actorId, type: "transfer", trace, text,
    from: { assigned_user_id: conv.assigned_user_id, department_id: conv.department_id, handling_mode: conv.handling_mode },
    to: next,
  });
  return r.ok(data, h);
}

export async function setConversationStatus(admin: SupabaseClient, r: Reply, a: { orgId: string; actorId: string; conv: Json; close: boolean; trace: string; h: H }) {
  const { orgId, actorId, conv, close, trace, h } = a;
  const already = close ? conv.status === "resolved" : conv.status !== "resolved";
  if (already) return r.ok({ id: conv.id, status: conv.status }, h);
  const patch = close ? { status: "resolved", resolved_at: new Date().toISOString(), unread_count: 0 } : { status: "open", resolved_at: null };
  const { data, error } = await admin.from("crm_conversas").update(patch).eq("organization_id", orgId).eq("id", conv.id).select("*").maybeSingle();
  if (error || !data) return r.fail(500, "UPDATE_FAILED", close ? "Não foi possível encerrar." : "Não foi possível reabrir.", trace, h);
  const actor = await actorName(admin, actorId);
  await conversationEvent(admin, conv, {
    actorId, type: close ? "closed" : "reopened", trace,
    text: close ? `${actor} encerrou o atendimento.` : `${actor} reabriu o atendimento.`,
    from: { status: conv.status }, to: { status: patch.status },
  });
  return r.ok(data, h);
}

// ─────────────────────────── contatos ───────────────────────────

export async function createLead(admin: SupabaseClient, r: Reply, a: { orgId: string; actorId: string; payload: Json; trace: string; h: H }) {
  const { orgId, actorId, payload, trace, h } = a;
  const tagIds = Array.isArray(payload.tag_ids) ? (payload.tag_ids as string[]) : [];
  if (!(await tagsInOrg(admin, orgId, tagIds))) return r.fail(422, "INVALID_PAYLOAD", "Etiqueta não encontrada.", trace, h);
  const phone = normalizePhone(String(payload.phone));
  const email = typeof payload.email === "string" && payload.email.trim() ? payload.email.trim().toLowerCase() : null;
  const company = typeof payload.company === "string" && payload.company.trim() ? payload.company.trim() : null;
  const source = typeof payload.source === "string" && payload.source.trim() ? payload.source.trim() : "Manual";

  const { data, error } = await admin
    .from("crm_contatos")
    .insert({ organization_id: orgId, name: String(payload.name).trim(), phone, email, company, source: { source }, ai_enabled: true })
    .select("id")
    .single();
  if (error?.code === "23505") return r.fail(409, "DUPLICATE", "Já existe um contato com este telefone.", trace, h);
  if (error || !data) return r.fail(500, "INSERT_FAILED", "Não foi possível criar o contato.", trace, h);
  if (tagIds.length) await admin.from("crm_contato_tags").insert(tagIds.map((tag_id) => ({ organization_id: orgId, contact_id: data.id, tag_id })));
  await activity(admin, { orgId, actorId, actor: await actorName(admin, actorId), contactId: data.id, type: "contact_created", description: `Contato criado (${source}).` });
  const { data: full } = await admin.from("crm_contatos").select(CONTACT_SELECT).eq("id", data.id).single();
  return r.ok(contactOut(full), h);
}

const FIELD_LABEL: Record<string, string> = { name: "nome", email: "e-mail", company: "empresa", assigned_user_id: "responsável", department_id: "departamento", priority: "prioridade", tag_ids: "etiquetas" };

export async function updateLead(admin: SupabaseClient, r: Reply, a: { orgId: string; actorId: string; payload: Json; trace: string; h: H }) {
  const { orgId, actorId, payload, trace, h } = a;
  const contactId = String(payload.contact_id);
  const patch = payload.patch as Json;
  const { data: current } = await admin.from("crm_contatos").select("id").eq("organization_id", orgId).eq("id", contactId).maybeSingle();
  if (!current) return r.fail(404, "NOT_FOUND", "Contato não encontrado.", trace, h);

  const row: Json = {};
  if ("name" in patch) row.name = String(patch.name).trim();
  if ("email" in patch) row.email = typeof patch.email === "string" && patch.email.trim() ? patch.email.trim().toLowerCase() : null;
  if ("company" in patch) row.company = typeof patch.company === "string" && patch.company.trim() ? patch.company.trim() : null;
  if ("priority" in patch) row.priority = patch.priority;
  if ("assigned_user_id" in patch) {
    if (patch.assigned_user_id && !(await activeMember(admin, orgId, String(patch.assigned_user_id)))) return r.fail(422, "INVALID_PAYLOAD", "O responsável escolhido não está ativo nesta organização.", trace, h);
    row.assigned_user_id = patch.assigned_user_id ?? null;
  }
  if ("department_id" in patch) {
    if (patch.department_id && !(await departmentName(admin, orgId, String(patch.department_id)))) return r.fail(422, "INVALID_PAYLOAD", "Departamento não encontrado.", trace, h);
    row.department_id = patch.department_id ?? null;
  }
  if (Object.keys(row).length) {
    const { error } = await admin.from("crm_contatos").update({ ...row, updated_at: new Date().toISOString() }).eq("organization_id", orgId).eq("id", contactId);
    if (error) return r.fail(500, "UPDATE_FAILED", "Não foi possível salvar o contato.", trace, h);
  }

  if (Array.isArray(patch.tag_ids)) {
    const want = [...new Set(patch.tag_ids as string[])];
    if (!(await tagsInOrg(admin, orgId, want))) return r.fail(422, "INVALID_PAYLOAD", "Etiqueta não encontrada.", trace, h);
    const { data: have } = await admin.from("crm_contato_tags").select("tag_id").eq("organization_id", orgId).eq("contact_id", contactId);
    const haveIds = (have ?? []).map((t) => t.tag_id as string);
    const remove = haveIds.filter((id) => !want.includes(id));
    const add = want.filter((id) => !haveIds.includes(id));
    if (remove.length) await admin.from("crm_contato_tags").delete().eq("organization_id", orgId).eq("contact_id", contactId).in("tag_id", remove);
    if (add.length) await admin.from("crm_contato_tags").insert(add.map((tag_id) => ({ organization_id: orgId, contact_id: contactId, tag_id })));
  }

  const changed = Object.keys(patch).map((k) => FIELD_LABEL[k] ?? k).join(", ");
  await activity(admin, { orgId, actorId, actor: await actorName(admin, actorId), contactId, type: "contact_updated", description: `Contato atualizado: ${changed}.` });
  const { data: full } = await admin.from("crm_contatos").select(CONTACT_SELECT).eq("id", contactId).single();
  return r.ok(contactOut(full), h);
}

// ─────────────────────────── funil ───────────────────────────

/** Usa a função do banco crm_move_opportunity (com trava de versão e registro de atividade), como o usuário. */
export async function updateStage(admin: SupabaseClient, userClient: SupabaseClient, r: Reply, a: { orgId: string; payload: Json; trace: string; h: H }) {
  const { orgId, payload, trace, h } = a;
  const { data: opp } = await admin.from("crm_oportunidades").select("id, version").eq("organization_id", orgId).eq("id", payload.opportunity_id).maybeSingle();
  if (!opp) return r.fail(404, "NOT_FOUND", "Oportunidade não encontrada.", trace, h);
  const { data, error } = await userClient.rpc("crm_move_opportunity", {
    p_opportunity: opp.id,
    p_stage: payload.stage_id,
    p_position: typeof payload.position === "number" ? payload.position : 0,
    p_expected_version: typeof payload.expected_version === "number" ? payload.expected_version : opp.version,
    p_lost_reason: typeof payload.lost_reason === "string" ? payload.lost_reason.trim() : null,
  });
  if (error) {
    const m = error.message;
    if (m.includes("CONFLICT")) return r.fail(409, "STATE_CONFLICT", "Esta oportunidade foi alterada por outra pessoa. Atualize e tente de novo.", trace, h);
    if (m.includes("LOST_REASON_REQUIRED")) return r.fail(422, "LOST_REASON_REQUIRED", "Informe o motivo da perda.", trace, h);
    if (m.includes("INVALID_STAGE")) return r.fail(422, "INVALID_STAGE", "Etapa inválida para este funil.", trace, h);
    if (m.includes("FORBIDDEN")) return r.fail(403, "FORBIDDEN", "Você não tem permissão para esta ação.", trace, h);
    return r.fail(500, "UPDATE_FAILED", "Não foi possível mover a oportunidade.", trace, h);
  }
  return r.ok(data, h);
}

// ─────────────────────────── follow-ups ───────────────────────────

export async function scheduleFollowup(admin: SupabaseClient, r: Reply, a: { orgId: string; actorId: string; payload: Json; trace: string; h: H }) {
  const { orgId, actorId, payload, trace, h } = a;
  const contactId = String(payload.contact_id);
  const { data: contact } = await admin.from("crm_contatos").select("id").eq("organization_id", orgId).eq("id", contactId).maybeSingle();
  if (!contact) return r.fail(404, "NOT_FOUND", "Contato não encontrado.", trace, h);
  const assigned = isUuid(payload.assigned_user_id) ? payload.assigned_user_id : null;
  if (assigned && !(await activeMember(admin, orgId, assigned))) return r.fail(422, "INVALID_PAYLOAD", "O responsável escolhido não está ativo nesta organização.", trace, h);
  const when = new Date(String(payload.scheduled_at));
  if (when.getTime() < Date.now() - 5 * 60_000) return r.fail(422, "INVALID_PAYLOAD", "Escolha uma data no futuro.", trace, h);

  const actor = await actorName(admin, actorId);
  const { data, error } = await admin
    .from("crm_followups")
    .insert({
      organization_id: orgId,
      contact_id: contactId,
      assigned_user_id: assigned,
      type: payload.type,
      status: "scheduled",
      reason: String(payload.reason).trim(),
      planned_message: typeof payload.planned_message === "string" ? payload.planned_message.trim() : "",
      scheduled_at: when.toISOString(),
      history: [{ at: new Date().toISOString(), status: "scheduled", note: `Agendado por ${actor}` }],
    })
    .select("*")
    .single();
  if (error || !data) return r.fail(500, "INSERT_FAILED", "Não foi possível agendar o follow-up.", trace, h);
  await refreshNextFollowup(admin, orgId, contactId);
  await activity(admin, { orgId, actorId, actor, contactId, type: "followup_scheduled", description: `Follow-up agendado: ${data.reason}.` });
  return r.ok(data, h);
}

const STATUS_NOTE: Record<string, string> = { scheduled: "Retomado", paused: "Pausado", done: "Concluído", cancelled: "Cancelado" };

export async function updateFollowup(admin: SupabaseClient, r: Reply, a: { orgId: string; actorId: string; payload: Json; trace: string; h: H }) {
  const { orgId, actorId, payload, trace, h } = a;
  const { data: fu } = await admin.from("crm_followups").select("*").eq("organization_id", orgId).eq("id", payload.followup_id).maybeSingle();
  if (!fu) return r.fail(404, "NOT_FOUND", "Follow-up não encontrado.", trace, h);
  const finished = fu.status === "done" || fu.status === "cancelled";

  const patch: Json = {};
  const notes: string[] = [];
  const status = payload.status as string | undefined;
  if (status && status !== fu.status) {
    if (finished) return r.fail(409, "STATE_CONFLICT", "Este follow-up já foi encerrado.", trace, h);
    if (status === "paused" && !["pending", "scheduled"].includes(fu.status)) return r.fail(409, "STATE_CONFLICT", "Só é possível pausar um follow-up agendado.", trace, h);
    patch.status = status;
    if (status === "scheduled") patch.paused_by_takeover = false;
    notes.push(STATUS_NOTE[status] ?? status);
  }
  if (payload.scheduled_at) {
    if (finished) return r.fail(409, "STATE_CONFLICT", "Este follow-up já foi encerrado.", trace, h);
    const when = new Date(String(payload.scheduled_at));
    if (when.getTime() < Date.now() - 5 * 60_000) return r.fail(422, "INVALID_PAYLOAD", "Escolha uma data no futuro.", trace, h);
    patch.scheduled_at = when.toISOString();
    if (!patch.status && ["paused", "failed", "pending"].includes(fu.status)) patch.status = "scheduled";
    notes.push(`Reagendado para ${when.toISOString()}`);
  }
  if ("assigned_user_id" in payload) {
    const to = isUuid(payload.assigned_user_id) ? payload.assigned_user_id : null;
    if (to && !(await activeMember(admin, orgId, to))) return r.fail(422, "INVALID_PAYLOAD", "O responsável escolhido não está ativo nesta organização.", trace, h);
    patch.assigned_user_id = to;
    notes.push(to ? `Responsável: ${await actorName(admin, to)}` : "Sem responsável");
  }
  if (!Object.keys(patch).length) return r.ok(fu, h);

  const actor = await actorName(admin, actorId);
  const history = [{ at: new Date().toISOString(), status: (patch.status as string) ?? fu.status, note: `${notes.join(" · ")} por ${actor}` }, ...((fu.history as unknown[]) ?? [])];
  const { data, error } = await admin.from("crm_followups").update({ ...patch, history, updated_at: new Date().toISOString() }).eq("organization_id", orgId).eq("id", fu.id).select("*").single();
  if (error || !data) return r.fail(500, "UPDATE_FAILED", "Não foi possível atualizar o follow-up.", trace, h);
  await refreshNextFollowup(admin, orgId, fu.contact_id as string);
  return r.ok(data, h);
}
