// ════════════════════════════════════════════════════════════════════
// Supabase Edge Function: crm-gateway
// Gateway seguro entre o navegador e o n8n/Evolution API.
//
//   navegador ──JWT──▶ crm-gateway ──HMAC──▶ n8n (/webhook/crm/*) ──▶ Evolution API
//
// Responsabilidades: autenticação, autorização por organização/permissão,
// validação de payload, rate limit, idempotência, timeout, rastreamento,
// registro de falhas. Segredos ficam em `supabase secrets` — nunca no frontend.
//
// Executadas aqui: equipe, plataforma, conversas (assumir/devolver à IA/transferir/
// encerrar/reabrir), contatos, funil e follow-ups (crm-actions.ts). Vão ao n8n só as
// que falam com o WhatsApp: send-message, get-media, mark-as-read.
// ════════════════════════════════════════════════════════════════════
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { decodeBase64 } from "jsr:@std/encoding@1/base64";
import {
  createLead,
  scheduleFollowup,
  setConversationStatus,
  transferConversation,
  updateFollowup,
  updateLead,
  updateStage,
  validateFollowupUpdate,
  validateLeadUpdate,
  validateNewFollowup,
  validateNewLead,
  validateStage,
  validateTransfer,
} from "./crm-actions.ts";

const N8N_BASE_URL = Deno.env.get("N8N_BASE_URL") ?? "";
const N8N_WEBHOOK_SECRET = Deno.env.get("N8N_WEBHOOK_SECRET") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").filter(Boolean);
const TIMEOUT_MS = 12_000;

type Json = Record<string, unknown>;

// Ação → permissão exigida, rota no n8n e validador de payload
const ACTIONS: Record<string, { permission: string; path: string; rate: number; validate: (p: Json) => string | null }> = {
  "send-message": { permission: "inbox.reply", path: "send-message", rate: 60, validate: (p) => (isUuid(p.conversation_id) && isUuid(p.client_message_id) && typeof p.content === "string" && p.content.length > 0 && p.content.length <= 4096 ? null : "payload inválido") },
  // Anexos e áudios usam o mesmo webhook do texto; o arquivo já está no Storage (enviado pelo navegador).
  "send-media": { permission: "inbox.reply", path: "send-message", rate: 30, validate: validateMedia },
  "mark-as-read": { permission: "inbox.view", path: "mark-as-read", rate: 120, validate: (p) => (isUuid(p.conversation_id) ? null : "conversation_id inválido") },
  takeover: { permission: "inbox.takeover", path: "", rate: 30, validate: (p) => (isUuid(p.conversation_id) ? null : "conversation_id inválido") },
  "release-ai": { permission: "inbox.takeover", path: "", rate: 30, validate: (p) => (isUuid(p.conversation_id) ? null : "conversation_id inválido") },
  // Conversas, contatos, funil e follow-ups: executadas aqui (crm-actions.ts), sem depender do n8n.
  transfer: { permission: "inbox.transfer", path: "", rate: 30, validate: validateTransfer },
  assign: { permission: "inbox.transfer", path: "", rate: 30, validate: validateTransfer },
  "close-conversation": { permission: "inbox.reply", path: "", rate: 30, validate: (p) => (isUuid(p.conversation_id) ? null : "conversation_id inválido") },
  "reopen-conversation": { permission: "inbox.reply", path: "", rate: 30, validate: (p) => (isUuid(p.conversation_id) ? null : "conversation_id inválido") },
  "create-lead": { permission: "contacts.edit", path: "", rate: 60, validate: validateNewLead },
  "update-lead": { permission: "contacts.edit", path: "", rate: 120, validate: validateLeadUpdate },
  "update-stage": { permission: "crm.edit", path: "", rate: 120, validate: validateStage },
  "register-conversion": { permission: "crm.edit", path: "register-conversion", rate: 20, validate: (p) => (isUuid(p.opportunity_id) ? null : "opportunity_id inválido") },
  "schedule-followup": { permission: "followups.manage", path: "", rate: 30, validate: validateNewFollowup },
  "cancel-followup": { permission: "followups.manage", path: "", rate: 60, validate: validateFollowupUpdate },
  "pause-followup": { permission: "followups.manage", path: "", rate: 60, validate: validateFollowupUpdate },
  "reschedule-followup": { permission: "followups.manage", path: "", rate: 60, validate: validateFollowupUpdate },
  "summarize-conversation": { permission: "inbox.view", path: "summarize-conversation", rate: 10, validate: (p) => (isUuid(p.conversation_id) ? null : "conversation_id inválido") },
  "update-agent-status": { permission: "agents.manage", path: "update-agent-status", rate: 10, validate: (p) => (isUuid(p.agent_id) ? null : "agent_id inválido") },
  "check-connection": { permission: "integrations.view", path: "check-connection", rate: 10, validate: () => null },
  "sync-contact": { permission: "contacts.edit", path: "sync-contact", rate: 20, validate: (p) => (isUuid(p.contact_id) ? null : "contact_id inválido") },
  // Executada aqui mesmo (não vai ao n8n): cria o usuário no Supabase Auth e o vínculo com a organização.
  "invite-user": { permission: "team.manage", path: "", rate: 10, validate: validateInvite },
  // Mídia de uma mensagem: guarda no Storage na 1ª vez (via n8n → Evolution) e devolve um link assinado.
  "get-media": { permission: "inbox.view", path: "get-media", rate: 120, validate: (p) => (isUuid(p.message_id) ? null : "message_id inválido") },
  // Equipe — executadas aqui, com as regras de negócio (último admin, a si mesmo, superadmin).
  "update-member": { permission: "team.manage", path: "", rate: 30, validate: validateMemberUpdate },
  "transfer-conversations": { permission: "team.manage", path: "", rate: 10, validate: (p) => (isUuid(p.from_user_id) && (p.to_user_id == null || isUuid(p.to_user_id)) ? null : "payload inválido") },
  // Plataforma — somente super admin (profiles.is_platform_admin).
  "set-organization-status": { permission: "platform.admin", path: "", rate: 10, validate: (p) => (isUuid(p.target_organization_id) && (p.status === "active" || p.status === "suspended") ? null : "payload inválido") },
  "create-organization": { permission: "platform.admin", path: "", rate: 5, validate: validateNewOrganization },
};

const INVITABLE_ROLES = ["org_admin", "manager", "agent", "specialist"]; // nunca "superadmin"

const OUTBOUND_TYPES = ["image", "video", "audio", "document"];
const MAX_OUTBOUND_BYTES = 16 * 1024 * 1024; // limite do WhatsApp para mídia comum
const OUTBOUND_URL_TTL = 15 * 60; // tempo para o WhatsApp baixar o arquivo

function validateMedia(p: Json): string | null {
  if (!isUuid(p.conversation_id) || !isUuid(p.client_message_id)) return "payload inválido";
  if (!OUTBOUND_TYPES.includes(String(p.message_type))) return "Tipo de arquivo inválido.";
  if (p.content != null && (typeof p.content !== "string" || p.content.length > 1024)) return "Legenda muito longa (até 1024 caracteres).";
  const m = p.media as Json | undefined;
  if (!m || typeof m !== "object") return "Arquivo ausente.";
  if (typeof m.path !== "string" || m.path.length > 300 || m.path.includes("..")) return "Arquivo inválido.";
  if (typeof m.mimetype !== "string" || m.mimetype.length > 120) return "Tipo de arquivo inválido.";
  if (typeof m.filename !== "string" || !m.filename.trim() || m.filename.length > 200) return "Nome de arquivo inválido.";
  if (typeof m.size !== "number" || m.size <= 0) return "Arquivo vazio.";
  if (m.size > MAX_OUTBOUND_BYTES) return "Arquivo maior que 16 MB.";
  return null;
}

function validateInvite(p: Json): string | null {
  if (typeof p.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email.trim()) || p.email.length > 254) return "E-mail inválido.";
  if (typeof p.role !== "string" || !INVITABLE_ROLES.includes(p.role)) return "Perfil de acesso inválido.";
  if (p.full_name != null && (typeof p.full_name !== "string" || p.full_name.length > 120)) return "Nome inválido.";
  if (p.department_id != null && !isUuid(p.department_id)) return "Departamento inválido.";
  return null;
}

function validateMemberUpdate(p: Json): string | null {
  if (!isUuid(p.member_id)) return "Membro inválido.";
  if (p.role != null && (typeof p.role !== "string" || !INVITABLE_ROLES.includes(p.role))) return "Perfil de acesso inválido.";
  if (p.active != null && typeof p.active !== "boolean") return "Status inválido.";
  if (p.department_ids != null && (!Array.isArray(p.department_ids) || p.department_ids.length > 50 || !p.department_ids.every(isUuid))) return "Departamentos inválidos.";
  for (const k of ["full_name", "job_title"]) {
    if (p[k] != null && (typeof p[k] !== "string" || (p[k] as string).length > 120)) return "Nome ou cargo inválido.";
  }
  if (typeof p.full_name === "string" && !p.full_name.trim()) return "Informe o nome.";
  return null;
}

const PLANS = ["starter", "professional", "enterprise"];

function validateNewOrganization(p: Json): string | null {
  if (typeof p.name !== "string" || p.name.trim().length < 2 || p.name.trim().length > 120) return "Informe o nome da organização (2 a 120 caracteres).";
  if (typeof p.slug !== "string" || !/^[a-z0-9-]{2,60}$/.test(p.slug)) return "Identificador inválido: use de 2 a 60 letras minúsculas, números ou hífen.";
  if (p.plan != null && (typeof p.plan !== "string" || !PLANS.includes(p.plan))) return "Plano inválido.";
  return null;
}

function isUuid(v: unknown): v is string {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
}

function cors(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0] ?? "";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-trace-id",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

/** Origem confiável para o link do convite (nunca um valor arbitrário vindo do navegador). */
function appOrigin(origin: string | null) {
  return origin && ALLOWED_ORIGINS.includes(origin) ? origin : (ALLOWED_ORIGINS[0] ?? "");
}

function reply(status: number, body: Json, headers: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });
}
const ok = (data: unknown, h: Record<string, string>) => reply(200, { success: true, data, error: null }, h);
const fail = (status: number, code: string, message: string, trace_id: string, h: Record<string, string>) =>
  reply(status, { success: false, data: null, error: { code, message, trace_id } }, h);

async function hmac(body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(N8N_WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function rateLimited(admin: SupabaseClient, userId: string, action: string, limit: number): Promise<boolean> {
  const window = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
  const { data } = await admin.rpc("crm_rate_hit", { p_user: userId, p_action: action, p_window: window });
  return typeof data === "number" && data > limit;
}

async function audit(admin: SupabaseClient, row: Json) {
  await admin.from("crm_auditoria").insert(row);
}

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers: h });
  const trace = req.headers.get("x-trace-id") ?? crypto.randomUUID();
  if (req.method !== "POST") return fail(405, "METHOD_NOT_ALLOWED", "Método não permitido.", trace, h);

  // 1. Autenticação — identidade vem do JWT, nunca do corpo da requisição
  const auth = req.headers.get("Authorization") ?? "";
  const userClient = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } } });
  const { data: u } = await userClient.auth.getUser();
  if (!u?.user) return fail(401, "UNAUTHENTICATED", "Sessão inválida ou expirada.", trace, h);
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  // 2. Validação do envelope
  let body: { action?: string; organization_id?: string; payload?: Json };
  try {
    body = await req.json();
  } catch {
    return fail(400, "INVALID_JSON", "Corpo inválido.", trace, h);
  }
  const spec = body.action ? ACTIONS[body.action] : undefined;
  if (!spec) return fail(400, "UNKNOWN_ACTION", "Ação desconhecida.", trace, h);
  if (!isUuid(body.organization_id)) return fail(400, "INVALID_ORG", "Organização inválida.", trace, h);
  const payload = body.payload ?? {};
  const invalid = spec.validate(payload);
  if (invalid) return fail(422, "INVALID_PAYLOAD", invalid, trace, h);

  // 3. Autorização — executada COMO o usuário (RLS + has_permission)
  //    O super admin da plataforma pode agir em qualquer organização (suporte e implantação).
  const { data: platformAdmin } = await userClient.rpc("is_platform_admin");
  let allowed = platformAdmin === true;
  if (!allowed && spec.permission !== "platform.admin") {
    const { data } = await userClient.rpc("has_permission", { p_org: body.organization_id, p_permission: spec.permission });
    allowed = data === true;
  }
  if (!allowed) {
    await audit(admin, { organization_id: body.organization_id, user_id: u.user.id, action: body.action, entity: "gateway", result: "denied", trace_id: trace });
    return fail(403, "FORBIDDEN", "Você não tem permissão para esta ação.", trace, h);
  }

  // 4. Rate limit
  if (await rateLimited(admin, u.user.id, body.action!, spec.rate)) return fail(429, "RATE_LIMITED", "Muitas solicitações. Aguarde um instante.", trace, h);

  if (body.action === "get-media") {
    return await getMedia(admin, userClient, { orgId: body.organization_id!, userId: u.user.id, messageId: String(payload.message_id), trace, h });
  }
  if (body.action === "update-member") return await updateMember(admin, { orgId: body.organization_id!, actorId: u.user.id, actorIsPlatformAdmin: platformAdmin === true, payload, trace, h });
  if (body.action === "transfer-conversations") return await transferConversations(admin, { orgId: body.organization_id!, actorId: u.user.id, payload, trace, h });
  if (body.action === "set-organization-status") return await setOrganizationStatus(admin, { actorId: u.user.id, payload, trace, h });
  if (body.action === "create-organization") return await createOrganization(admin, { actorId: u.user.id, payload, trace, h });
  const R = { ok, fail };
  const base = { orgId: body.organization_id!, actorId: u.user.id, payload, trace, h };
  if (body.action === "create-lead") return await createLead(admin, R, base);
  if (body.action === "update-lead") return await updateLead(admin, R, base);
  if (body.action === "update-stage") return await updateStage(admin, userClient, R, base);
  if (body.action === "schedule-followup") return await scheduleFollowup(admin, R, base);
  if (body.action === "cancel-followup" || body.action === "pause-followup" || body.action === "reschedule-followup") {
    const status = body.action === "cancel-followup" ? "cancelled" : body.action === "pause-followup" ? "paused" : payload.status;
    return await updateFollowup(admin, R, { ...base, payload: { ...payload, status } });
  }
  if (body.action === "invite-user") {
    return await inviteUser(admin, { orgId: body.organization_id!, actorId: u.user.id, payload, origin: appOrigin(req.headers.get("origin")), trace, h });
  }

  // 5. Resolução de contexto no servidor (não confiar no navegador)
  let context: Json = {};
  if (isUuid(payload.conversation_id)) {
    // Lida como o usuário: se o RLS não permitir, a conversa "não existe".
    const { data: conv } = await userClient
      .from("crm_conversas")
      .select("id, organization_id, contact_id, connection_id, department_id, handling_mode, assigned_user_id, status, handling_version, contact:crm_contatos(phone, whatsapp_jid, legacy_contact_reference), connection:crm_conexoes(instance_name)")
      .eq("id", payload.conversation_id)
      .eq("organization_id", body.organization_id)
      .maybeSingle();
    if (!conv) return fail(404, "NOT_FOUND", "Conversa não encontrada.", trace, h);
    if ((body.action === "send-message" || body.action === "send-media") && conv.handling_mode === "ai") {
      return fail(409, "AI_ACTIVE", "A IA está ativa nesta conversa. Assuma o atendimento antes de responder.", trace, h);
    }
    context = { conversation: conv };
  }

  // Marcar como lida: zera o contador do CRM e envia a confirmação de leitura (tiques azuis)
  // ao WhatsApp via n8n. A conversa já foi lida COMO o usuário acima; se ele não a enxerga, foi 404.
  if (body.action === "mark-as-read") {
    const { error } = await admin.from("crm_conversas").update({ unread_count: 0 }).eq("id", payload.conversation_id).eq("organization_id", body.organization_id).gt("unread_count", 0);
    if (error) return fail(500, "UPDATE_FAILED", "Não foi possível marcar como lida.", trace, h);
    const receipts = await sendReadReceipts(admin, { orgId: body.organization_id!, userId: u.user.id, conv: context.conversation as Json, trace });
    return ok({ conversation_id: payload.conversation_id, unread_count: 0, whatsapp_read: receipts }, h);
  }

  if (body.action === "transfer" || body.action === "assign") {
    return await transferConversation(admin, R, { ...base, conv: context.conversation as Json });
  }
  if (body.action === "close-conversation" || body.action === "reopen-conversation") {
    return await setConversationStatus(admin, R, { ...base, conv: context.conversation as Json, close: body.action === "close-conversation" });
  }

  // 6. Assumir / devolver à IA: transação única no banco, sem chamada externa
  if (body.action === "takeover" || body.action === "release-ai") {
    const fn = body.action === "takeover" ? "crm_takeover" : "crm_release_ai";
    const { error } = await userClient.rpc(fn, { p_conversation: payload.conversation_id, p_trace: trace });
    if (error) return fail(409, error.message.includes("NO_AGENT") ? "NO_AGENT" : "STATE_CONFLICT", "Não foi possível alterar o atendimento.", trace, h);
    // O banco já desligou/religou o agente na mesma transação (gatilho crm_handling_effects):
    // a troca vale mesmo com o servidor de automações fora do ar.
    return ok({ conversation_id: payload.conversation_id, handling_mode: body.action === "takeover" ? "human" : "ai" }, h);
  }

  // Anexo: o arquivo precisa estar na pasta de envios da própria organização.
  // O WhatsApp baixa por um link temporário; o banco guarda só o caminho no Storage.
  let forwardPayload: Json = payload;
  if (body.action === "send-media") {
    const m = payload.media as Json;
    const path = String(m.path);
    const conv = context.conversation as Json;
    if (!path.startsWith(`${body.organization_id}/outbound/${conv.id}/`)) return fail(422, "INVALID_PAYLOAD", "Arquivo inválido.", trace, h);
    const { data: signed, error: signErr } = await admin.storage.from(MEDIA_BUCKET).createSignedUrl(path, OUTBOUND_URL_TTL);
    if (signErr || !signed?.signedUrl) return fail(422, "MEDIA_NOT_FOUND", "O arquivo não foi encontrado. Anexe de novo.", trace, h);
    const meta = { path, mimetype: String(m.mimetype), filename: String(m.filename).trim(), size: Number(m.size) };
    forwardPayload = {
      conversation_id: payload.conversation_id,
      client_message_id: payload.client_message_id,
      message_type: payload.message_type,
      content: typeof payload.content === "string" ? payload.content : "",
      quoted_message_id: payload.quoted_message_id ?? null,
      media: { url: signed.signedUrl, mimetype: meta.mimetype, filename: meta.filename },
      media_meta: meta,
    };
  }

  // 7. Idempotência de envio: client_message_id único por organização
  if ((body.action === "send-message" || body.action === "send-media") && isUuid(payload.client_message_id)) {
    const { data: existing } = await admin
      .from("crm_mensagens")
      .select("id, external_message_id, status")
      .eq("organization_id", body.organization_id)
      .eq("client_message_id", payload.client_message_id)
      .maybeSingle();
    if (existing) return ok({ message_id: existing.id, external_message_id: existing.external_message_id, status: existing.status }, h);
  }

  // 8. Encaminha ao n8n com assinatura HMAC e timeout. Sem retentativa automática
  //    para ações que enviam mensagens (evita duplicidade).
  if (!N8N_BASE_URL || !N8N_WEBHOOK_SECRET) return fail(503, "NOT_CONFIGURED", "Integração não configurada.", trace, h);
  const out = JSON.stringify({ action: body.action, organization_id: body.organization_id, user_id: u.user.id, trace_id: trace, payload: forwardPayload, context, sent_at: new Date().toISOString() });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${N8N_BASE_URL.replace(/\/$/, "")}/webhook/crm/${spec.path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // Autenticação nativa do nó Webhook do n8n (Header Auth) — nada a configurar no servidor do n8n.
        "X-Metrica-Token": N8N_WEBHOOK_SECRET,
        // Assinatura do corpo, para quem quiser validar integridade além do token.
        "X-Metrica-Signature": await hmac(out),
        "X-Trace-Id": trace,
      },
      body: out,
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => null)) as { success?: boolean; data?: unknown; error?: { code: string; message: string } } | null;
    if (!res.ok || !json?.success) {
      await audit(admin, { organization_id: body.organization_id, user_id: u.user.id, action: body.action, entity: "gateway", result: "error", trace_id: trace, after_state: { status: res.status, error: json?.error ?? null } });
      return fail(502, json?.error?.code ?? "UPSTREAM_ERROR", json?.error?.message ?? "Falha ao processar no servidor de automações.", trace, h);
    }
    return ok(json.data ?? null, h);
  } catch (e) {
    const timeout = (e as Error).name === "AbortError";
    await audit(admin, { organization_id: body.organization_id, user_id: u.user.id, action: body.action, entity: "gateway", result: "error", trace_id: trace, after_state: { timeout } });
    // Timeout: o envio pode ter ocorrido. O cliente NÃO deve reenviar com outro client_message_id
    // sem antes consultar o status (o Realtime atualizará a mensagem quando o n8n confirmar).
    return fail(504, timeout ? "TIMEOUT" : "UPSTREAM_UNREACHABLE", timeout ? "O servidor demorou para responder. Verifique o status antes de reenviar." : "Servidor de automações indisponível.", trace, h);
  } finally {
    clearTimeout(timer);
  }
});

/**
 * Convite de usuário para a organização.
 * - Conta nova: cria o usuário (sem e-mail) e devolve o link de convite para o administrador enviar.
 * - Conta que ainda não definiu senha: gera um link novo (o anterior expira em 1 h).
 * - Conta já ativa: apenas vincula à organização; a pessoa entra com a senha que já tem.
 */
async function inviteUser(
  admin: SupabaseClient,
  a: { orgId: string; actorId: string; payload: Json; origin: string; trace: string; h: Record<string, string> },
): Promise<Response> {
  const { orgId, actorId, payload, origin, trace, h } = a;
  const email = String(payload.email).trim().toLowerCase();
  const role = String(payload.role);
  const fullName = typeof payload.full_name === "string" ? payload.full_name.trim() : "";
  const departmentId = isUuid(payload.department_id) ? payload.department_id : null;

  const { data: org } = await admin.from("organizations").select("name").eq("id", orgId).maybeSingle();
  if (!org) return fail(404, "NOT_FOUND", "Organização não encontrada.", trace, h);
  if (departmentId) {
    const { data: dep } = await admin.from("crm_departamentos").select("id").eq("id", departmentId).eq("organization_id", orgId).maybeSingle();
    if (!dep) return fail(422, "INVALID_PAYLOAD", "Departamento não pertence à organização.", trace, h);
  }

  const escaped = email.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { data: profile } = await admin.from("profiles").select("id").ilike("email", escaped).maybeSingle();

  let userId: string | null = profile?.id ?? null;
  let confirmed = false;
  if (userId) {
    const { data: existing } = await admin.auth.admin.getUserById(userId);
    confirmed = Boolean(existing?.user?.email_confirmed_at || existing?.user?.last_sign_in_at);
    const { data: member } = await admin.from("organization_members").select("active").eq("organization_id", orgId).eq("user_id", userId).maybeSingle();
    if (member?.active && confirmed) return fail(409, "ALREADY_MEMBER", "Este e-mail já é membro ativo da organização.", trace, h);
  }

  let inviteLink: string | null = null;
  if (!confirmed) {
    // A página de convite lê organização e perfil do banco; nada sensível vai na URL.
    const redirectTo = `${origin}/accept-invite`;
    const { data: link, error } = await admin.auth.admin.generateLink({ type: "invite", email, options: { redirectTo, data: fullName ? { full_name: fullName } : undefined } });
    if (error || !link?.user || !link.properties?.action_link) {
      await audit(admin, { organization_id: orgId, user_id: actorId, action: "invite-user", entity: "organization_members", result: "error", trace_id: trace, after_state: { email, error: error?.message ?? null } });
      return fail(502, "INVITE_FAILED", "Não foi possível gerar o convite.", trace, h);
    }
    userId = link.user.id;
    inviteLink = link.properties.action_link;
  }

  const { error: memberError } = await admin
    .from("organization_members")
    .upsert({ organization_id: orgId, user_id: userId, role, department_ids: departmentId ? [departmentId] : [], active: true }, { onConflict: "organization_id,user_id" });
  if (memberError) {
    await audit(admin, { organization_id: orgId, user_id: actorId, action: "invite-user", entity: "organization_members", entity_id: userId, result: "error", trace_id: trace, after_state: { email, role, error: memberError.message } });
    return fail(500, "MEMBERSHIP_FAILED", "Usuário criado, mas não foi possível vinculá-lo à organização.", trace, h);
  }
  if (fullName) await admin.from("profiles").update({ full_name: fullName }).eq("id", userId).eq("full_name", "");

  await audit(admin, { organization_id: orgId, user_id: actorId, action: "invite-user", entity: "organization_members", entity_id: userId, result: "success", trace_id: trace, after_state: { email, role, department_id: departmentId, existing_account: confirmed } });
  return ok({ user_id: userId, status: confirmed ? "added" : "invited", invite_link: inviteLink }, h);
}

const MEDIA_BUCKET = "crm-media";
const MEDIA_TYPES = ["image", "audio", "video", "document"];
const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
const SIGNED_URL_TTL = 60 * 60; // 1 h
const EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac", "audio/amr": "amr",
  "video/mp4": "mp4", "video/3gpp": "3gp", "video/quicktime": "mov",
  "application/pdf": "pdf",
};

function extFor(mime: string, fileName: string | null) {
  const fromName = fileName?.match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toLowerCase();
  return fromName ?? EXT[mime.split(";")[0]!.trim().toLowerCase()] ?? "bin";
}

/**
 * Link temporário para a mídia de uma mensagem. A mensagem é lida COMO o usuário (RLS):
 * quem não vê a conversa não obtém a mídia. Na primeira vez, baixa o arquivo pela
 * Evolution (via n8n, que guarda a credencial), salva no bucket privado e grava media_path.
 */
async function getMedia(
  admin: SupabaseClient,
  userClient: SupabaseClient,
  a: { orgId: string; userId: string; messageId: string; trace: string; h: Record<string, string> },
): Promise<Response> {
  const { orgId, userId, messageId, trace, h } = a;
  const { data: msg } = await userClient
    .from("crm_mensagens")
    .select("id, conversation_id, message_type, external_message_id, media_path, media_mimetype, media_filename, connection:crm_conexoes(instance_name)")
    .eq("id", messageId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (!msg) return fail(404, "NOT_FOUND", "Mensagem não encontrada.", trace, h);
  if (!MEDIA_TYPES.includes(msg.message_type)) return fail(422, "NOT_MEDIA", "Esta mensagem não tem mídia.", trace, h);

  let path: string | null = msg.media_path;
  let mime: string | null = msg.media_mimetype;
  let fileName: string | null = msg.media_filename;

  if (!path) {
    const instance = (msg.connection as { instance_name?: string } | null)?.instance_name;
    // Áudio do WhatsApp é OGG/Opus, que o Safari/iPhone não toca: a Evolution converte para MP4 (AAC).
    const isAudio = msg.message_type === "audio";
    if (!msg.external_message_id || !instance) return fail(404, "MEDIA_UNAVAILABLE", "Mídia indisponível.", trace, h);
    if (!N8N_BASE_URL || !N8N_WEBHOOK_SECRET) return fail(503, "NOT_CONFIGURED", "Integração não configurada.", trace, h);

    const out = JSON.stringify({ action: "get-media", organization_id: orgId, user_id: userId, trace_id: trace, payload: { instance, external_message_id: msg.external_message_id, convert_to_mp4: isAudio }, sent_at: new Date().toISOString() });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    let media: { base64?: string; mimetype?: string | null; file_name?: string | null } | null = null;
    try {
      const res = await fetch(`${N8N_BASE_URL.replace(/\/$/, "")}/webhook/crm/get-media`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Metrica-Token": N8N_WEBHOOK_SECRET, "X-Metrica-Signature": await hmac(out), "X-Trace-Id": trace },
        body: out,
        signal: controller.signal,
      });
      const json = (await res.json().catch(() => null)) as { success?: boolean; data?: typeof media; error?: { code: string; message: string } } | null;
      if (!res.ok || !json?.success || !json.data?.base64) {
        await audit(admin, { organization_id: orgId, user_id: userId, action: "get-media", entity: "crm_mensagens", entity_id: messageId, result: "error", trace_id: trace, after_state: { status: res.status, error: json?.error ?? null } });
        return fail(502, json?.error?.code ?? "MEDIA_UNAVAILABLE", json?.error?.message ?? "Não foi possível baixar a mídia.", trace, h);
      }
      media = json.data;
    } catch (e) {
      const timeout = (e as Error).name === "AbortError";
      return fail(504, timeout ? "TIMEOUT" : "UPSTREAM_UNREACHABLE", timeout ? "A mídia demorou para baixar. Tente de novo." : "Servidor de automações indisponível.", trace, h);
    } finally {
      clearTimeout(timer);
    }

    const bytes = decodeBase64(media!.base64!);
    if (bytes.byteLength > MAX_MEDIA_BYTES) return fail(413, "MEDIA_TOO_LARGE", "Arquivo grande demais para exibir.", trace, h);
    if (isAudio) {
      mime = media!.mimetype ?? "audio/mp4"; // tipo do arquivo convertido, não o do WhatsApp
    } else {
      mime = mime ?? media!.mimetype ?? "application/octet-stream";
      fileName = fileName ?? media!.file_name ?? null;
    }
    path = `${orgId}/${msg.conversation_id}/${msg.id}.${extFor(mime, isAudio ? null : fileName)}`;

    const { error: upErr } = await admin.storage.from(MEDIA_BUCKET).upload(path, bytes, { contentType: mime, upsert: true });
    if (upErr) return fail(500, "STORAGE_FAILED", "Não foi possível guardar a mídia.", trace, h);
    await admin.from("crm_mensagens").update({ media_path: path, media_mimetype: mime, media_filename: fileName, media_size: bytes.byteLength }).eq("id", msg.id);
  }

  const download = msg.message_type === "document" ? (fileName ?? true) : undefined;
  const { data: signed, error: signErr } = await admin.storage.from(MEDIA_BUCKET).createSignedUrl(path, SIGNED_URL_TTL, download ? { download } : undefined);
  if (signErr || !signed?.signedUrl) return fail(500, "STORAGE_FAILED", "Não foi possível gerar o link da mídia.", trace, h);
  return ok({ url: signed.signedUrl, mimetype: mime, file_name: fileName, expires_in: SIGNED_URL_TTL }, h);
}

/** JID do contato no WhatsApp: o que veio da Evolution, ou o telefone no formato padrão. */
function contactJid(contact: { phone?: string | null; whatsapp_jid?: string | null; legacy_contact_reference?: string | null } | null): string | null {
  if (contact?.whatsapp_jid) return contact.whatsapp_jid;
  if (contact?.legacy_contact_reference?.includes("@")) return contact.legacy_contact_reference;
  const digits = contact?.phone?.replace(/\D/g, "");
  return digits ? `${digits}@s.whatsapp.net` : null;
}

/**
 * Confirmação de leitura no WhatsApp (tiques azuis) para as mensagens recebidas ainda sem read_at.
 * Melhor esforço: uma falha aqui não desfaz o "marcar como lida" do CRM; as mensagens sem
 * confirmação ficam com read_at nulo e são reenviadas na próxima vez que a conversa for lida.
 */
async function sendReadReceipts(
  admin: SupabaseClient,
  a: { orgId: string; userId: string; conv: Json; trace: string },
): Promise<{ sent: number; failed: number } | null> {
  const conv = a.conv as { id: string; contact?: { phone?: string | null; whatsapp_jid?: string | null; legacy_contact_reference?: string | null } | null; connection?: { instance_name?: string | null } | null };
  const instance = conv.connection?.instance_name;
  const remoteJid = contactJid(conv.contact ?? null);
  if (!instance || !remoteJid || !N8N_BASE_URL || !N8N_WEBHOOK_SECRET) return null;

  const { data: pending } = await admin
    .from("crm_mensagens")
    .select("id, external_message_id")
    .eq("organization_id", a.orgId)
    .eq("conversation_id", conv.id)
    .eq("direction", "inbound")
    .is("read_at", null)
    .not("external_message_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(20);
  if (!pending?.length) return { sent: 0, failed: 0 };

  const out = JSON.stringify({ action: "mark-as-read", organization_id: a.orgId, user_id: a.userId, trace_id: a.trace, payload: { instance, remote_jid: remoteJid, message_ids: pending.map((m) => m.external_message_id) }, sent_at: new Date().toISOString() });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${N8N_BASE_URL.replace(/\/$/, "")}/webhook/crm/mark-as-read`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Metrica-Token": N8N_WEBHOOK_SECRET, "X-Metrica-Signature": await hmac(out), "X-Trace-Id": a.trace },
      body: out,
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => null)) as { success?: boolean; data?: { read?: string[] } } | null;
    const read = new Set(json?.data?.read ?? []);
    const ids = pending.filter((m) => read.has(m.external_message_id!)).map((m) => m.id);
    if (ids.length) await admin.from("crm_mensagens").update({ read_at: new Date().toISOString() }).in("id", ids);
    if (!res.ok || ids.length < pending.length) {
      await audit(admin, { organization_id: a.orgId, user_id: a.userId, action: "mark-as-read", entity: "crm_conversas", entity_id: conv.id, result: "error", trace_id: a.trace, after_state: { status: res.status, sent: ids.length, failed: pending.length - ids.length } });
    }
    return { sent: ids.length, failed: pending.length - ids.length };
  } catch (e) {
    await audit(admin, { organization_id: a.orgId, user_id: a.userId, action: "mark-as-read", entity: "crm_conversas", entity_id: conv.id, result: "error", trace_id: a.trace, after_state: { timeout: (e as Error).name === "AbortError" } });
    return { sent: 0, failed: pending.length };
  } finally {
    clearTimeout(timer);
  }
}

type Member = { id: string; user_id: string; role: string; active: boolean; department_ids: string[] | null };

/**
 * Edita um membro da organização: perfil de acesso, departamentos, ativo/inativo, nome e cargo.
 * Regras: ninguém muda o próprio perfil nem se desativa; a organização nunca fica sem um
 * administrador ativo; superadmin e contas da equipe da plataforma só são editados por ela.
 */
async function updateMember(
  admin: SupabaseClient,
  a: { orgId: string; actorId: string; actorIsPlatformAdmin: boolean; payload: Json; trace: string; h: Record<string, string> },
): Promise<Response> {
  const { orgId, actorId, payload: p, trace, h } = a;
  const { data: m } = await admin.from("organization_members").select("id, user_id, role, active, department_ids").eq("id", p.member_id).eq("organization_id", orgId).maybeSingle<Member>();
  if (!m) return fail(404, "NOT_FOUND", "Membro não encontrado.", trace, h);
  const { data: target } = await admin.from("profiles").select("full_name, job_title, is_platform_admin").eq("id", m.user_id).maybeSingle();
  if (m.role === "superadmin" || (target?.is_platform_admin && !a.actorIsPlatformAdmin)) {
    return fail(403, "FORBIDDEN", "Este usuário é gerenciado pela equipe da plataforma.", trace, h);
  }

  const role = typeof p.role === "string" ? p.role : m.role;
  const active = typeof p.active === "boolean" ? p.active : m.active;
  if (m.user_id === actorId && (role !== m.role || !active)) {
    return fail(422, "SELF_CHANGE", "Você não pode alterar o próprio perfil de acesso nem desativar o próprio acesso.", trace, h);
  }
  if (m.role === "org_admin" && m.active && (role !== "org_admin" || !active)) {
    const { count } = await admin.from("organization_members").select("id", { count: "exact", head: true }).eq("organization_id", orgId).eq("role", "org_admin").eq("active", true).neq("id", m.id);
    if (!count) return fail(409, "LAST_ADMIN", "A organização precisa de pelo menos um administrador ativo.", trace, h);
  }

  let departmentIds = m.department_ids ?? [];
  if (Array.isArray(p.department_ids)) {
    departmentIds = [...new Set(p.department_ids as string[])];
    if (departmentIds.length) {
      const { data: deps } = await admin.from("crm_departamentos").select("id").eq("organization_id", orgId).in("id", departmentIds);
      if ((deps?.length ?? 0) !== departmentIds.length) return fail(422, "INVALID_PAYLOAD", "Departamento não pertence à organização.", trace, h);
    }
  }

  const { error } = await admin.from("organization_members").update({ role, active, department_ids: departmentIds }).eq("id", m.id);
  if (error) return fail(500, "UPDATE_FAILED", "Não foi possível salvar o membro.", trace, h);

  const profilePatch: Json = {};
  if (typeof p.full_name === "string") profilePatch.full_name = p.full_name.trim();
  if (typeof p.job_title === "string") profilePatch.job_title = p.job_title.trim() || null;
  if (Object.keys(profilePatch).length) await admin.from("profiles").update(profilePatch).eq("id", m.user_id);

  await audit(admin, {
    organization_id: orgId, user_id: actorId, action: "update-member", entity: "organization_members", entity_id: m.id, result: "success", trace_id: trace,
    before_state: { role: m.role, active: m.active, department_ids: m.department_ids, full_name: target?.full_name, job_title: target?.job_title },
    after_state: { role, active, department_ids: departmentIds, ...profilePatch },
  });
  return ok({ member_id: m.id, role, active, department_ids: departmentIds }, h);
}

/** Passa as conversas em aberto de um atendente para outro (ou deixa sem responsável). */
async function transferConversations(
  admin: SupabaseClient,
  a: { orgId: string; actorId: string; payload: Json; trace: string; h: Record<string, string> },
): Promise<Response> {
  const { orgId, actorId, payload: p, trace, h } = a;
  const from = String(p.from_user_id);
  const to = isUuid(p.to_user_id) ? p.to_user_id : null;
  if (to === from) return fail(422, "INVALID_PAYLOAD", "Escolha outro atendente para receber as conversas.", trace, h);
  const { data: fromMember } = await admin.from("organization_members").select("id").eq("organization_id", orgId).eq("user_id", from).maybeSingle();
  if (!fromMember) return fail(404, "NOT_FOUND", "Membro não encontrado.", trace, h);
  if (to) {
    const { data: toMember } = await admin.from("organization_members").select("id").eq("organization_id", orgId).eq("user_id", to).eq("active", true).maybeSingle();
    if (!toMember) return fail(422, "INVALID_PAYLOAD", "O atendente de destino não está ativo nesta organização.", trace, h);
  }
  const { data: moved, error } = await admin
    .from("crm_conversas")
    .update({ assigned_user_id: to })
    .eq("organization_id", orgId)
    .eq("assigned_user_id", from)
    .neq("status", "resolved")
    .select("id");
  if (error) return fail(500, "UPDATE_FAILED", "Não foi possível transferir as conversas.", trace, h);
  await audit(admin, { organization_id: orgId, user_id: actorId, action: "transfer-conversations", entity: "crm_conversas", result: "success", trace_id: trace, after_state: { from_user_id: from, to_user_id: to, conversations: moved?.length ?? 0 } });
  return ok({ moved: moved?.length ?? 0 }, h);
}

/** Suspende ou reativa uma organização inteira (todos os acessos dependem de status = active). */
async function setOrganizationStatus(admin: SupabaseClient, a: { actorId: string; payload: Json; trace: string; h: Record<string, string> }): Promise<Response> {
  const { actorId, payload: p, trace, h } = a;
  const { data: org, error } = await admin.from("organizations").update({ status: p.status }).eq("id", p.target_organization_id).select("id, status").maybeSingle();
  if (error) return fail(500, "UPDATE_FAILED", "Não foi possível alterar a organização.", trace, h);
  if (!org) return fail(404, "NOT_FOUND", "Organização não encontrada.", trace, h);
  await audit(admin, { organization_id: org.id, user_id: actorId, action: "set-organization-status", entity: "organizations", entity_id: org.id, result: "success", trace_id: trace, after_state: { status: org.status } });
  return ok(org, h);
}

const DEFAULT_STAGES: { name: string; color: string; kind: string }[] = [
  { name: "Novo lead", color: "#1AAFE2", kind: "open" },
  { name: "Primeiro contato", color: "#38BDF8", kind: "open" },
  { name: "Em qualificação", color: "#5B34E0", kind: "open" },
  { name: "Lead qualificado", color: "#7424E7", kind: "open" },
  { name: "Em negociação", color: "#A855F7", kind: "open" },
  { name: "Convertido", color: "#22C55E", kind: "won" },
  { name: "Perdido", color: "#EF4444", kind: "lost" },
];

/** Cria uma organização com configurações e o funil padrão. O admin é convidado em seguida (invite-user). */
async function createOrganization(admin: SupabaseClient, a: { actorId: string; payload: Json; trace: string; h: Record<string, string> }): Promise<Response> {
  const { actorId, payload: p, trace, h } = a;
  const { data: org, error } = await admin
    .from("organizations")
    .insert({ name: String(p.name).trim(), slug: p.slug, plan: p.plan ?? "starter", status: "active", timezone: "America/Sao_Paulo" })
    .select("id, name, slug, plan, status")
    .single();
  if (error) {
    if (error.code === "23505") return fail(409, "SLUG_TAKEN", "Já existe uma organização com este identificador.", trace, h);
    return fail(500, "CREATE_FAILED", "Não foi possível criar a organização.", trace, h);
  }
  const { data: pipe } = await admin.from("crm_pipelines").insert({ organization_id: org.id, name: "Vendas", is_default: true }).select("id").single();
  if (pipe) {
    await admin.from("crm_etapas").insert(DEFAULT_STAGES.map((s, i) => ({ organization_id: org.id, pipeline_id: pipe.id, name: s.name, color: s.color, kind: s.kind, position: i })));
  }
  await audit(admin, { organization_id: org.id, user_id: actorId, action: "create-organization", entity: "organizations", entity_id: org.id, result: "success", trace_id: trace, after_state: org });
  return ok(org, h);
}
