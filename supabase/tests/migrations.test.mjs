import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2];
process.on("unhandledRejection", (e) => {
  console.log("ERRO:", e.message, e.constraint ? `(constraint ${e.constraint})` : "", e.where ?? "");
  process.exit(1);
});
const db = new PGlite({ extensions: { pg_trgm } });
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "✓" : "✗"} ${msg}`); if (!cond) fails++; };
const one = async (sql, params) => (await db.query(sql, params)).rows[0];

// ───── Stubs mínimos do ambiente Supabase ─────
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'service_role') $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
  alter table storage.objects enable row level security;
  create publication supabase_realtime;
  -- Tabela legada (estrutura mínima conhecida)
  create table public.contatos_agente (user_number text, user_name text, agente text);
  -- formato real: user_number = remoteJid completo
  insert into public.contatos_agente values ('5512988887777@s.whatsapp.net', 'Contato Teste', 'recepcionista');
`);

// ───── Migrations ─────
const dir = join(root, "supabase", "migrations");
for (const f of readdirSync(dir).sort()) {
  const sql = readFileSync(join(dir, f), "utf8").replace(/create extension if not exists pgcrypto;/g, "");
  try {
    await db.exec(sql);
    ok(true, `migration ${f}`);
  } catch (e) {
    ok(false, `migration ${f}: ${e.message}`);
    process.exit(1);
  }
}
// idempotência: rodar de novo
for (const f of readdirSync(dir).sort()) {
  try {
    await db.exec(readFileSync(join(dir, f), "utf8").replace(/create extension if not exists pgcrypto;/g, ""));
  } catch (e) {
    ok(false, `re-execução ${f}: ${e.message}`);
  }
}
ok(true, "migrations re-executáveis (idempotentes)");

const seed = readFileSync(join(root, "supabase", "seed.sql"), "utf8").replaceAll("saomatheus", "inst-teste");
await db.exec(seed);
await db.exec(seed);
ok((await one("select count(*)::int n from crm_etapas")).n === 9, "seed: 9 etapas, idempotente");
ok((await one("select count(*)::int n from crm_conexoes where agent_id is not null")).n === 1, "seed: conexão vinculada ao agente");

// ───── Usuários e organizações ─────
const org = (await one("select id from organizations where slug='sao-matheus'")).id;
await db.exec(`insert into organizations (name, slug) values ('Outra Empresa', 'outra')`);
const org2 = (await one("select id from organizations where slug='outra'")).id;
const u1 = (await one("insert into auth.users (email) values ('admin@teste') returning id")).id;
const u2 = (await one("insert into auth.users (email) values ('fora@teste') returning id")).id;
const u3 = (await one("insert into auth.users (email) values ('atendente@teste') returning id")).id;
ok((await one("select count(*)::int n from profiles")).n === 3, "trigger cria perfis");
await db.query("insert into organization_members (organization_id, user_id, role) values ($1,$2,'org_admin'), ($3,$4,'org_admin'), ($1,$5,'agent')", [org, u1, org2, u2, u3]);
const asUser = (uid) => db.exec(`set request.jwt.claim.sub = '${uid}'; set request.jwt.claim.role = 'authenticated';`);
const asService = () => db.exec(`reset request.jwt.claim.sub; reset request.jwt.claim.role;`);

// ───── Ingestão de mensagem do cliente ─────
const upsert = (id, fromMe, text) => ({
  event: "messages.upsert",
  instance: "inst-teste",
  data: { key: { remoteJid: "5512988887777@s.whatsapp.net", fromMe, id }, pushName: "Contato Teste", message: { conversation: text }, messageTimestamp: Math.floor(Date.now() / 1000) },
});
let r = await one("select crm_ingest_evolution($1::jsonb) r", [JSON.stringify(upsert("EXT1", false, "Oi"))]);
ok(r.r.ok && r.r.kind === "message", "ingestão de mensagem recebida");
await one("select crm_ingest_evolution($1::jsonb) r", [JSON.stringify(upsert("EXT1", false, "Oi"))]);
ok((await one("select count(*)::int n from crm_mensagens where external_message_id='EXT1'")).n === 1, "evento repetido não duplica (dedupe)");
const conv = await one("select * from crm_conversas order by created_at limit 1");
ok(conv.handling_mode === "ai" && conv.unread_count === 1, "conversa criada com IA ativa e 1 não lida");
ok((await one("select legacy_contact_reference ref from crm_contatos")).ref === "5512988887777@s.whatsapp.net", "legacy_contact_reference = JID completo (chave de contatos_agente)");
r = await one("select crm_ingest_evolution($1::jsonb) r", [JSON.stringify({ ...upsert("G1", false, "x"), data: { ...upsert("G1", false, "x").data, key: { remoteJid: "123@g.us", fromMe: false, id: "G1" } } })]);
ok(r.r.kind === "ignored", "mensagens de grupo ignoradas");
r = await one("select crm_ingest_evolution($1::jsonb) r", [JSON.stringify({ ...upsert("Z", false, "x"), instance: "desconhecida" })]);
ok(r.r.ok === false, "instância desconhecida é rejeitada");


// ───── Endereçamento LID ─────
const lidEvt = upsert("LID1", false, "Oi via LID");
lidEvt.data.key = { remoteJid: "123456789012345@lid", remoteJidAlt: "5512977776666@s.whatsapp.net", fromMe: false, id: "LID1", addressingMode: "lid" };
await one("select crm_ingest_evolution($1::jsonb)", [JSON.stringify(lidEvt)]);
const lidc = await one("select phone, legacy_contact_reference ref from crm_contatos where phone='5512977776666'");
ok(!!lidc && lidc.ref === "123456789012345@lid", "LID: telefone real via remoteJidAlt, referência = JID @lid");
ok((await one("select crm_can_auto_reply_by_instance('inst-teste','123456789012345@lid') v")).v === true, "LID: re-checagem resolve o contato pelo JID @lid");
await one("select crm_record_ai_reply('inst-teste','123456789012345@lid','LIDAI1','resposta')");
ok((await one("select count(*)::int n from crm_contatos where phone like '1234567%'")).n === 0, "LID: resposta da IA não cria contato com dígitos do LID");

// ───── Resposta da IA + corrida do eco fromMe ─────
await one("select crm_ingest_evolution($1::jsonb)", [JSON.stringify(upsert("AI1", true, "Olá! Sou o assistente."))]); // eco chega primeiro
await one("select crm_record_ai_reply('inst-teste', '5512988887777@s.whatsapp.net', 'AI1', 'Olá! Sou o assistente.')");
const ai = await db.query("select sender_type from crm_mensagens where external_message_id='AI1'");
ok(ai.rows.length === 1 && ai.rows[0].sender_type === "ai", "eco fromMe + registro da IA: uma mensagem, autoria 'ai'");
ok((await one("select crm_can_auto_reply_by_instance('inst-teste','5512988887777@s.whatsapp.net') v")).v === true, "IA pode responder enquanto handling_mode=ai");

// ───── Isolamento (RLS) ─────
await db.exec("grant usage on schema public, auth to authenticated; grant select, insert, update on all tables in schema public to authenticated; grant execute on all functions in schema auth to authenticated;");
// as revogações por coluna das migrations precisam ser reaplicadas após o grant amplo acima
await db.exec(`revoke update on public.crm_contatos, public.crm_conversas, public.crm_oportunidades from authenticated;
  grant update (name, email, company, avatar_url, assigned_user_id, department_id, priority, metadata, source, next_followup_at) on public.crm_contatos to authenticated;
  grant update (priority, muted, unread_count) on public.crm_conversas to authenticated;
  revoke select on public.crm_integracoes from authenticated;`);
await asUser(u2);
await db.exec("set role authenticated");
ok((await one("select count(*)::int n from crm_contatos")).n === 0, "RLS: usuário de outra organização não vê contatos");
ok((await one("select count(*)::int n from crm_mensagens")).n === 0, "RLS: nem mensagens");
await db.exec("reset role");
await asUser(u1);
await db.exec("set role authenticated");
ok((await one("select count(*)::int n from crm_contatos")).n === 2, "RLS: membro vê os contatos da própria organização");
let blocked = false;
try {
  await db.query("update crm_conversas set handling_mode='human' where id=$1", [conv.id]);
} catch {
  blocked = true;
}
ok(blocked, "navegador não altera handling_mode diretamente");
await db.exec("reset role");

// ───── Assumir atendimento ─────
await asUser(u1);
await one("select crm_takeover($1)", [conv.id]);
await asService();
const after = await one("select c.handling_mode, c.assigned_user_id, ct.ai_enabled from crm_conversas c join crm_contatos ct on ct.id=c.contact_id where c.id=$1", [conv.id]);
ok(after.handling_mode === "human" && after.assigned_user_id === u1 && after.ai_enabled === false, "crm_takeover: modo humano, atribuído, IA desligada");
ok((await one("select crm_can_auto_reply_by_instance('inst-teste','5512988887777@s.whatsapp.net') v")).v === false, "re-checagem bloqueia a IA após assumir");
r = await one("select crm_sync_legacy_agent($1,'off') r", [conv.id]);
ok(r.r.rows === 1 && (await one("select agente from contatos_agente")).agente === "off", "contatos_agente.agente = 'off' (OFF_AGENT)");
await asUser(u2);
let denied = false;
try { await one("select crm_takeover($1)", [conv.id]); } catch (e) { denied = /FORBIDDEN/.test(e.message); }
ok(denied, "usuário de outra organização não consegue assumir");
await asService();

// ───── Envio pelo CRM ─────
const cid = "11111111-1111-4111-8111-111111111111";
r = await one("select crm_outbound_prepare($1,$2,$3,$4,'text','Olá, aqui é a Ana') r", [org, conv.id, u1, cid]);
ok(r.r.ok && !r.r.already && r.r.phone === "5512988887777" && r.r.instance === "inst-teste", "prepare: mensagem pendente + telefone e instância");
const r2 = await one("select crm_outbound_prepare($1,$2,$3,$4,'text','Olá, aqui é a Ana') r", [org, conv.id, u1, cid]);
ok(r2.r.already && r2.r.message_id === r.r.message_id, "prepare idempotente (mesmo client_message_id)");
await one("select crm_ingest_evolution($1::jsonb)", [JSON.stringify(upsert("OUT1", true, "Olá, aqui é a Ana"))]); // eco antes do retorno
r = await one("select crm_outbound_result($1,'OUT1',true) r", [r.r.message_id]);
ok(r.r.status === "sent" && (await one("select count(*)::int n from crm_mensagens where external_message_id='OUT1'")).n === 1, "resultado: 'sent', eco removido, sem duplicar");
await one("select crm_ingest_evolution($1::jsonb)", [JSON.stringify({ event: "messages.update", instance: "inst-teste", data: { keyId: "OUT1", status: "DELIVERY_ACK" } })]);
ok((await one("select status from crm_mensagens where external_message_id='OUT1'")).status === "delivered", "ack DELIVERY_ACK → delivered");
await one("select crm_ingest_evolution($1::jsonb)", [JSON.stringify({ event: "messages.update", instance: "inst-teste", data: { keyId: "OUT1", status: "READ" } })]);
ok((await one("select status from crm_mensagens where external_message_id='OUT1'")).status === "read", "ack READ → read");
const fcid = "22222222-2222-4222-8222-222222222222";
const fp = await one("select crm_outbound_prepare($1,$2,$3,$4,'text','teste') r", [org, conv.id, u1, fcid]);
r = await one("select crm_outbound_result($1,null,false,'Instância desconectada') r", [fp.r.message_id]);
ok(r.r.status === "failed", "falha de envio registrada como 'failed'");
await one("select crm_ingest_evolution($1::jsonb)", [JSON.stringify(upsert("PHONE1", true, "respondi pelo celular"))]);
ok((await one("select sender_type from crm_mensagens where external_message_id='PHONE1'")).sender_type === "human", "mensagem enviada pelo celular conectado = humano");

// ───── Devolver à IA ─────
await asUser(u1);
await one("select crm_release_ai($1)", [conv.id]);
await asService();
ok((await one("select handling_mode from crm_conversas where id=$1", [conv.id])).handling_mode === "ai", "crm_release_ai: volta para IA");
r = await one("select crm_outbound_prepare($1,$2,$3,$4,'text','x') r", [org, conv.id, u1, "33333333-3333-4333-8333-333333333333"]);
ok(r.r.ok === false && r.r.code === "AI_ACTIVE", "envio humano bloqueado com IA ativa");
await one("select crm_sync_legacy_agent($1,'recepcionista')", [conv.id]);
ok((await one("select agente from contatos_agente")).agente === "recepcionista", "contatos_agente.agente = 'recepcionista' (ON_AGENT)");

// ───── Permissões ─────
await asUser(u3);
ok((await one("select has_permission($1,'inbox.takeover') v", [org])).v === true, "atendente pode assumir");
ok((await one("select has_permission($1,'settings.manage') v", [org])).v === false, "atendente não gerencia configurações");
await asService();

// ───── Mover etapa ─────
const st = await db.query("select id, kind from crm_etapas order by position");
const contactId = (await one("select id from crm_contatos where phone='5512988887777'")).id;
const op = await one("insert into crm_oportunidades (organization_id, contact_id, pipeline_id, stage_id, title) select $1, $2, pipeline_id, id, 'Teste' from crm_etapas where position=0 returning *", [org, contactId]);
await asUser(u1);
let lr = false;
try { await one("select crm_move_opportunity($1,$2,0,0)", [op.id, st.rows.find((s) => s.kind === "lost").id]); } catch (e) { lr = /LOST_REASON_REQUIRED/.test(e.message); }
ok(lr, "perda exige motivo");
const moved = await one("select * from crm_move_opportunity($1,$2,0,0)", [op.id, st.rows.find((s) => s.kind === "won").id]);
ok(moved.status === "won" && moved.version === 1, "conversão registrada com versão incrementada");
let conflict = false;
try { await one("select crm_move_opportunity($1,$2,0,0)", [op.id, st.rows[1].id]); } catch (e) { conflict = /CONFLICT/.test(e.message); }
ok(conflict, "versão desatualizada gera CONFLICT (drag & drop concorrente)");
await asService();
ok((await one("select count(*)::int n from crm_auditoria where entity='crm_oportunidades'")).n >= 2, "auditoria registrou as alterações");

// ───── Atendimento humano × IA (0014): cenários obrigatórios ─────
{
  const jid = "5512955554444@s.whatsapp.net";
  await db.exec(`insert into contatos_agente values ('${jid}', 'Lead Guarda', 'recepcionista')`);
  const say = (id, text = "oi", ref = jid) => {
    const e = upsert(id, false, text);
    e.data.key.remoteJid = ref;
    return one("select crm_ingest_evolution($1::jsonb) r", [JSON.stringify(e)]);
  };
  const auth = async (trigger, o = {}) => (await one("select crm_authorize_ai_send($1,$2,$3,$4,$5,$6) r", ["inst-teste", o.jid ?? jid, trigger, o.kind ?? "reply", o.content ?? "Resposta", "exec-1"])).r;
  const get = () => one("select c.*, ct.ai_enabled, a.agente from crm_conversas c join crm_contatos ct on ct.id=c.contact_id left join contatos_agente a on a.user_number=ct.legacy_contact_reference where ct.phone='5512955554444' order by c.created_at desc limit 1");
  const user = async (uid, sql, p) => { await asUser(uid); try { return await one(sql, p); } finally { await asService(); } };

  await say("G-1");
  let c = await get();
  ok((await auth("G-1")).allowed === true, "[1] IA ativa: resposta autorizada");

  // IA gerando / mensagem em fila quando o operador assume (mesmo gatilho G-1, já autorizado antes)
  await user(u1, "select crm_takeover($1)", [c.id]);
  c = await get();
  ok(c.handling_mode === "human" && c.agente === "off" && c.ai_enabled === false, "[2] assumir: IA desligada no banco inteiro, sem depender de chamada externa");
  let a = await auth("G-1");
  ok(a.allowed === false && a.reason === "human_active", "[4][5] resposta em geração/fila bloqueada depois de assumir");
  await say("G-2");
  a = await auth("G-2");
  ok(a.allowed === false && (await get()).unread_count >= 2, "[3] mensagem nova com humano: aparece no CRM e a IA não responde");
  ok((await get()).handling_mode === "human", "[6] estado persistido (releitura)");
  a = await auth(null, { kind: "followup" });
  ok(a.allowed === false && a.reason === "human_active", "[10] follow-up bloqueado com humano ativo");
  const log = await one("select count(*)::int n, max(after_state->>'reason') reason from crm_auditoria where action='ai-send-blocked' and entity_id=$1", [c.id]);
  ok(log.n === 3 && log.reason === "human_active", "tentativas bloqueadas registradas nos logs técnicos");

  // Reativação
  await db.query("insert into crm_followups(organization_id,contact_id,type,status,reason,planned_message,scheduled_at,paused_by_takeover) values ($1,$2,'ai','paused','vencido','x',now()-interval '1 hour',true), ($1,$2,'ai','paused','futuro','x',now()+interval '1 day',true)", [org, c.contact_id]);
  await user(u3, "select crm_release_ai($1)", [c.id]);
  c = await get();
  ok(c.handling_mode === "ai" && c.agente === "recepcionista" && c.ai_enabled === true, "[7] reativar: IA ligada em todos os controles");
  a = await auth("G-1");
  ok(a.allowed === false && a.reason === "stale_execution", "resposta antiga (antes de assumir) não sai após reativar");
  ok((await auth("G-2")).allowed === false, "resposta a mensagem recebida durante o atendimento humano não sai após reativar");
  await say("G-3");
  ok((await auth("G-3")).allowed === true, "[7] mensagem nova após reativar: IA responde");
  const fu = (await db.query("select reason,status from crm_followups where contact_id=$1 order by reason", [c.contact_id])).rows;
  ok(fu.find((f) => f.reason === "futuro").status === "scheduled" && fu.find((f) => f.reason === "vencido").status === "cancelled", "reativar: follow-up futuro volta, vencido é cancelado");
  const ev = await one("select actor_id, from_state->>'handling_mode' f, to_state->>'handling_mode' t from crm_eventos_atendimento where conversation_id=$1 and type='release_ai'", [c.id]);
  ok(ev.actor_id === u3 && ev.f === "human" && ev.t === "ai", "auditoria: quem reativou e a mudança de estado");

  // Encaminhamento pela IA
  const handoff = async (t) => (await one("select crm_ai_handoff('inst-teste',$1,$2,'Quer o Plenitude','Maceió','exec-2') r", [jid, t])).r;
  await db.query("update crm_contatos set assigned_user_id=null where id=$1", [c.contact_id]);
  let h = await handoff("G-3");
  c = await get();
  ok(h.transferred && h.conversation_id === c.id && c.handling_mode === "unassigned" && c.agente === "off", "[8] qualificação concluída: mesma conversa vai para a fila humana");
  ok((await one("select count(*)::int n from crm_notificacoes where link='/app/inbox/'||$1", [c.id])).n === 2, "[8] equipe notificada no CRM");
  ok((await one("select count(*)::int n from crm_mensagens where conversation_id=$1 and message_type='note' and content like '%Plenitude%'", [c.id])).n === 1, "[8] resumo disponível para quem assumir");
  ok((await auth("G-3")).allowed === true, "[8] aviso de encaminhamento da própria execução é enviado");
  await say("G-4", "quem é o responsável?");
  a = await auth("G-4");
  ok(a.allowed === false && a.reason === "ai_paused", "[8] depois do encaminhamento a IA não responde mais");
  ok((await handoff("G-3")).transferred === false, "encaminhamento repetido não duplica");
  await user(u1, "select crm_takeover($1)", [c.id]);
  ok((await auth("G-3")).allowed === false, "humano assumiu: nem o aviso de encaminhamento passa");

  // Encaminhar para o responsável já definido
  await user(u1, "select crm_release_ai($1)", [c.id]);
  await db.query("update crm_contatos set assigned_user_id=$2 where id=$1", [c.contact_id, u3]);
  await say("G-5");
  await handoff("G-5");
  c = await get();
  ok(c.handling_mode === "human" && c.assigned_user_id === u3, "encaminha direto ao responsável do contato");
  ok((await auth("G-5")).allowed === true, "aviso ainda sai para o responsável automático");
  await db.query("insert into crm_mensagens(organization_id,conversation_id,contact_id,direction,sender_type,message_type,content,status) values ($1,$2,$3,'outbound','human','text','oi','sent')", [org, c.id, c.contact_id]);
  ok((await auth("G-5")).allowed === false, "humano já escreveu: aviso atrasado bloqueado");

  // Encerrada: IA não reabre; nova conversa de contato com IA desligada continua pausada
  await db.query("update crm_conversas set status='resolved' where id=$1", [c.id]);
  ok((await auth("G-5")).reason === "conversation_closed", "conversa encerrada: resposta atrasada bloqueada");
  await say("G-6");
  c = await get();
  ok(c.handling_mode === "unassigned" && (await auth("G-6")).allowed === false, "nova conversa: IA só volta com ação explícita");

  // Contatos externos
  await user(u1, "select crm_release_ai($1)", [c.id]);
  await say("G-7");
  for (const t of ["Fale em https://wa.me/558200001111", "Ligue (82) 90000-2222", "Chame no 82 90000-3333", "+55 82 9000-4444"]) {
    a = await auth("G-7", { content: t });
    ok(a.allowed && a.content_replaced && !/\d{4}/.test(a.content), `[9] contato externo removido: ${t}`);
  }
  for (const t of ["Plenitude: R$ 67/mês, até 12 pessoas", "CNPJ 18.211.626/0001-02", "Seu número é (12) 95555-4444?", "assistencialsaomatheus.com.br"]) {
    a = await auth("G-7", { content: t });
    ok(a.content === t && !a.content_replaced, `texto normal preservado: ${t}`);
  }

  // LID, instância não cadastrada e privilégio
  const lid = "123456789012345@lid";
  const lc = await one("select c.id from crm_conversas c join crm_contatos t on t.id=c.contact_id where t.phone='5512977776666'");
  await user(u1, "select crm_takeover($1)", [lc.id]);
  ok((await auth("LID1", { jid: lid })).allowed === false, "contato @lid também é bloqueado");
  ok((await one("select crm_authorize_ai_send('outra-inst','551@s','X') r")).r.allowed === true, "instância fora do CRM: comportamento legado");
  const priv = await one("select has_function_privilege('authenticated','crm_authorize_ai_send(text,text,text,text,text,text)','execute') a, has_function_privilege('authenticated','crm_ai_handoff(text,text,text,text,text,text)','execute') b, has_function_privilege('service_role','crm_authorize_ai_send(text,text,text,text,text,text)','execute') c");
  ok(!priv.a && !priv.b && priv.c, "funções da IA só para o servidor");
}

console.log(fails ? `\n${fails} FALHA(S)` : "\nTODOS OS TESTES PASSARAM");
process.exit(fails ? 1 : 0);
