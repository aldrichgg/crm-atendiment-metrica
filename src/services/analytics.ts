/**
 * Cálculo de indicadores. Função pura: recebe as linhas da organização e o período.
 * Enquanto a RPC crm_dashboard não existir no Postgres, o liveRepository busca as
 * linhas (com RLS) e calcula aqui, no navegador (ver docs/METRICAS.md).
 *
 * Critérios (documentados também em docs/METRICAS.md):
 *  - Lead: contato criado no período (crm_contatos.created_at).
 *  - Lead qualificado: oportunidade criada no período cuja etapa atual está em
 *    "Lead qualificado" ou adiante (inclui convertidos).
 *  - Conversão: oportunidade com status "won" que entrou na etapa ganha no período.
 *  - Perda: oportunidade com status "lost" que entrou na etapa perdida no período.
 *  - Taxa de conversão: conversões ÷ (conversões + perdas) no período.
 *  - 1ª resposta: intervalo entre a 1ª mensagem inbound da conversa e a 1ª outbound
 *    seguinte (IA ou humano), para conversas abertas no período.
 */
import type { Contact, Conversation, Department, Followup, Message, Opportunity, Profile, Stage, Task, Agent } from "@/types/domain";
import { endOfDay, format, startOfDay, startOfMonth, endOfMonth, subDays, subMonths, eachDayOfInterval } from "date-fns";

export type RangePreset = "today" | "yesterday" | "7d" | "30d" | "month" | "prev_month" | "custom";
export interface DateRange {
  preset: RangePreset;
  from: string;
  to: string;
}

export function rangeFromPreset(preset: RangePreset, now = new Date()): DateRange {
  const mk = (a: Date, b: Date): DateRange => ({ preset, from: a.toISOString(), to: b.toISOString() });
  switch (preset) {
    case "today":
      return mk(startOfDay(now), endOfDay(now));
    case "yesterday":
      return mk(startOfDay(subDays(now, 1)), endOfDay(subDays(now, 1)));
    case "7d":
      return mk(startOfDay(subDays(now, 6)), endOfDay(now));
    case "month":
      return mk(startOfMonth(now), endOfDay(now));
    case "prev_month":
      return mk(startOfMonth(subMonths(now, 1)), endOfMonth(subMonths(now, 1)));
    case "30d":
    default:
      return mk(startOfDay(subDays(now, 29)), endOfDay(now));
  }
}

export interface DashboardData {
  generated_at: string;
  range: DateRange;
  kpis: {
    total_leads: number;
    new_leads: number;
    open_conversations: number;
    resolved_conversations: number;
    waiting_reply: number;
    ai_conversations: number;
    human_conversations: number;
    qualified_leads: number;
    forwarded_specialist: number;
    conversions: number;
    lost: number;
    conversion_rate: number | null;
    pipeline_value: number;
    won_value: number;
    avg_first_response_sec: number | null;
    followups_pending: number;
    tasks_overdue: number;
  };
  dailyLeads: { date: string; leads: number; qualified: number }[];
  conversionsByDay: { date: string; won: number; lost: number }[];
  funnel: { stage: string; count: number; color: string }[];
  sources: { source: string; leads: number; conversions: number }[];
  attendants: { name: string; conversations: number; resolved: number }[];
  departments: { name: string; conversations: number; resolved: number }[];
  /** Situação dos follow-ups (todas as datas). */
  followupStatus: { status: string; count: number }[];
  aiVsHuman: { name: string; value: number }[];
  hourly: { hour: string; messages: number }[];
  lostReasons: { reason: string; count: number }[];
  revenue: { date: string; value: number }[];
  campaigns: { campaign: string; leads: number; qualified: number; conversions: number }[];
  agents: { name: string; handled: number; qualified: number; forwarded: number }[];
  /** Dados de investimento em mídia não existem ainda — mantido nulo de propósito. */
  spend: null;
}

export interface AnalyticsInput {
  contacts: Contact[];
  conversations: Conversation[];
  messages: Message[];
  opportunities: Opportunity[];
  stages: Stage[];
  followups: Followup[];
  tasks: Task[];
  profiles: Profile[];
  agents: Agent[];
  departments?: Department[];
}

const inRange = (iso: string | null | undefined, r: DateRange) => !!iso && iso >= r.from && iso <= r.to;

export interface DashboardFilters {
  assigneeId?: string;
  source?: string;
}

/** Aplica filtros de atendente e origem de forma consistente em todas as entidades. */
function applyFilters(d: AnalyticsInput, f?: DashboardFilters): AnalyticsInput {
  if (!f?.assigneeId && !f?.source) return d;
  const contacts = d.contacts.filter((c) => (!f.source || c.source.source === f.source) && (!f.assigneeId || c.assigned_user_id === f.assigneeId));
  const ids = new Set(contacts.map((c) => c.id));
  const convs = d.conversations.filter((c) => (f.source ? ids.has(c.contact_id) : true) && (!f.assigneeId || c.assigned_user_id === f.assigneeId));
  const convIds = new Set(convs.map((c) => c.id));
  return {
    ...d,
    contacts,
    conversations: convs,
    messages: d.messages.filter((m) => convIds.has(m.conversation_id)),
    opportunities: d.opportunities.filter((o) => (!f.source || o.source === f.source) && (!f.assigneeId || o.assigned_user_id === f.assigneeId)),
    followups: d.followups.filter((x) => ids.has(x.contact_id)),
    tasks: d.tasks.filter((t) => !f.assigneeId || t.assigned_user_id === f.assigneeId),
    profiles: f.assigneeId ? d.profiles.filter((p) => p.id === f.assigneeId) : d.profiles,
  };
}

export function computeDashboard(input: AnalyticsInput, range: DateRange, filters?: DashboardFilters, now = new Date()): DashboardData {
  const d = applyFilters(input, filters);
  const stageById = new Map(d.stages.map((s) => [s.id, s]));
  const qualifiedPos = d.stages.find((s) => s.name === "Lead qualificado")?.position ?? 3;
  const forwardedStage = d.stages.find((s) => s.name === "Encaminhado ao especialista");

  const newContacts = d.contacts.filter((c) => inRange(c.created_at, range));
  const oppsCreated = d.opportunities.filter((o) => inRange(o.created_at, range));
  const isQualified = (o: Opportunity) => {
    const s = stageById.get(o.stage_id);
    return !!s && s.kind !== "lost" && (s.kind === "won" || s.position >= qualifiedPos);
  };
  const won = d.opportunities.filter((o) => o.status === "won" && inRange(o.stage_entered_at, range));
  const lost = d.opportunities.filter((o) => o.status === "lost" && inRange(o.stage_entered_at, range));
  const openOpps = d.opportunities.filter((o) => o.status === "open");

  const days = eachDayOfInterval({ start: new Date(range.from), end: new Date(range.to) });
  const dayKey = (iso: string) => format(new Date(iso), "yyyy-MM-dd");
  const label = (dt: Date) => format(dt, days.length > 2 ? "dd/MM" : "dd/MM");

  const dailyLeads = days.map((dt) => {
    const k = format(dt, "yyyy-MM-dd");
    return {
      date: label(dt),
      leads: newContacts.filter((c) => dayKey(c.created_at) === k).length,
      qualified: oppsCreated.filter((o) => dayKey(o.created_at) === k && isQualified(o)).length,
    };
  });
  const conversionsByDay = days.map((dt) => {
    const k = format(dt, "yyyy-MM-dd");
    return {
      date: label(dt),
      won: won.filter((o) => dayKey(o.stage_entered_at) === k).length,
      lost: lost.filter((o) => dayKey(o.stage_entered_at) === k).length,
    };
  });
  const revenue = days.map((dt) => {
    const k = format(dt, "yyyy-MM-dd");
    return { date: label(dt), value: won.filter((o) => dayKey(o.stage_entered_at) === k).reduce((a, o) => a + o.estimated_value, 0) };
  });

  const sortedStages = [...d.stages].sort((a, b) => a.position - b.position);
  const funnel = sortedStages
    .filter((s) => s.kind !== "lost")
    .map((s) => ({
      stage: s.name,
      color: s.color,
      count: d.opportunities.filter((o) => {
        const os = stageById.get(o.stage_id);
        return os && os.kind !== "lost" && (os.kind === "won" ? true : os.position >= s.position) && (s.kind !== "won" || os.kind === "won");
      }).length,
    }));

  const srcMap = new Map<string, { leads: number; conversions: number }>();
  newContacts.forEach((c) => {
    const e = srcMap.get(c.source.source) ?? { leads: 0, conversions: 0 };
    e.leads++;
    srcMap.set(c.source.source, e);
  });
  won.forEach((o) => {
    const e = srcMap.get(o.source) ?? { leads: 0, conversions: 0 };
    e.conversions++;
    srcMap.set(o.source, e);
  });
  const sources = [...srcMap].map(([source, v]) => ({ source, ...v })).sort((a, b) => b.leads - a.leads);

  const campMap = new Map<string, { leads: number; qualified: number; conversions: number }>();
  newContacts.forEach((c) => {
    const k = c.source.utm_campaign;
    if (!k) return;
    const e = campMap.get(k) ?? { leads: 0, qualified: 0, conversions: 0 };
    e.leads++;
    const opp = d.opportunities.find((o) => o.contact_id === c.id);
    if (opp && isQualified(opp)) e.qualified++;
    if (opp?.status === "won") e.conversions++;
    campMap.set(k, e);
  });
  const campaigns = [...campMap].map(([campaign, v]) => ({ campaign, ...v })).sort((a, b) => b.leads - a.leads);

  const convsInRange = d.conversations.filter((c) => inRange(c.last_message_at, range) || inRange(c.opened_at, range));
  // Perfis já são só os membros da organização (inclui admins que também atendem).
  const attendants = d.profiles
    .map((p) => ({
      name: p.full_name.trim() || "Atendente",
      conversations: convsInRange.filter((c) => c.assigned_user_id === p.id && c.handling_mode === "human").length,
      resolved: convsInRange.filter((c) => c.assigned_user_id === p.id && c.status === "resolved").length,
    }))
    .filter((a) => a.conversations + a.resolved > 0);

  const ai = convsInRange.filter((c) => c.handling_mode === "ai").length;
  const human = convsInRange.filter((c) => c.handling_mode === "human").length;
  const unassigned = convsInRange.filter((c) => c.handling_mode === "unassigned").length;

  const msgsInRange = d.messages.filter((m) => inRange(m.created_at, range) && m.message_type !== "event" && m.message_type !== "note");
  const hourly = Array.from({ length: 24 }, (_, h) => ({
    hour: `${String(h).padStart(2, "0")}h`,
    messages: msgsInRange.filter((m) => new Date(m.created_at).getHours() === h).length,
  }));

  const reasonMap = new Map<string, number>();
  lost.forEach((o) => reasonMap.set(o.lost_reason ?? "Não informado", (reasonMap.get(o.lost_reason ?? "Não informado") ?? 0) + 1));
  const lostReasons = [...reasonMap].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);

  // Tempo de primeira resposta
  const byConv = new Map<string, Message[]>();
  d.messages.forEach((m) => {
    if (m.message_type === "event" || m.message_type === "note") return;
    const arr = byConv.get(m.conversation_id) ?? [];
    arr.push(m);
    byConv.set(m.conversation_id, arr);
  });
  const frt: number[] = [];
  d.conversations
    .filter((c) => inRange(c.opened_at, range))
    .forEach((c) => {
      const msgs = (byConv.get(c.id) ?? []).sort((a, b) => a.created_at.localeCompare(b.created_at));
      const firstIn = msgs.find((m) => m.direction === "inbound");
      const firstOut = firstIn && msgs.find((m) => m.direction === "outbound" && m.created_at >= firstIn.created_at);
      if (firstIn && firstOut) frt.push((Date.parse(firstOut.created_at) - Date.parse(firstIn.created_at)) / 1000);
    });

  const nowIso = now.toISOString();
  const openConvs = d.conversations.filter((c) => c.status !== "resolved");
  // Por agente: oportunidades de contatos cujas conversas passaram por ele.
  const agents = d.agents.map((a) => {
    const contactsOfAgent = new Set(d.conversations.filter((c) => c.agent_id === a.id).map((c) => c.contact_id));
    return {
      name: a.name.replace(/ — .*/, ""),
      handled: convsInRange.filter((c) => c.agent_id === a.id).length,
      qualified: oppsCreated.filter((o) => isQualified(o) && contactsOfAgent.has(o.contact_id)).length,
      forwarded: forwardedStage ? d.opportunities.filter((o) => o.stage_id === forwardedStage.id && contactsOfAgent.has(o.contact_id)).length : 0,
    };
  });

  const depName = new Map((d.departments ?? []).map((x) => [x.id, x.name]));
  const depMap = new Map<string, { conversations: number; resolved: number }>();
  convsInRange.forEach((c) => {
    const k = c.department_id ? (depName.get(c.department_id) ?? "Departamento removido") : "Sem departamento";
    const e = depMap.get(k) ?? { conversations: 0, resolved: 0 };
    if (c.status === "resolved") e.resolved++;
    else e.conversations++;
    depMap.set(k, e);
  });
  const departments = [...depMap].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.conversations + b.resolved - (a.conversations + a.resolved));

  const FOLLOWUP_STATUS: Record<string, string> = { pending: "Pendentes", scheduled: "Agendados", sent: "Enviados", paused: "Pausados", cancelled: "Cancelados", failed: "Com falha", done: "Concluídos", completed: "Concluídos" };
  const fuMap = new Map<string, number>();
  d.followups.forEach((f) => {
    const k = FOLLOWUP_STATUS[f.status] ?? f.status;
    fuMap.set(k, (fuMap.get(k) ?? 0) + 1);
  });
  const followupStatus = [...fuMap].map(([status, count]) => ({ status, count }));

  return {
    generated_at: nowIso,
    range,
    kpis: {
      total_leads: d.contacts.length,
      new_leads: newContacts.length,
      open_conversations: openConvs.length,
      resolved_conversations: d.conversations.filter((c) => c.status === "resolved" && inRange(c.resolved_at, range)).length,
      waiting_reply: openConvs.filter((c) => c.last_message_sender === "contact").length,
      ai_conversations: openConvs.filter((c) => c.handling_mode === "ai").length,
      human_conversations: openConvs.filter((c) => c.handling_mode === "human").length,
      qualified_leads: oppsCreated.filter(isQualified).length,
      forwarded_specialist: forwardedStage ? d.opportunities.filter((o) => o.stage_id === forwardedStage.id).length : 0,
      conversions: won.length,
      lost: lost.length,
      conversion_rate: won.length + lost.length > 0 ? won.length / (won.length + lost.length) : null,
      pipeline_value: openOpps.reduce((a, o) => a + o.estimated_value, 0),
      won_value: won.reduce((a, o) => a + o.estimated_value, 0),
      avg_first_response_sec: frt.length ? frt.reduce((a, b) => a + b, 0) / frt.length : null,
      followups_pending: d.followups.filter((f) => ["pending", "scheduled"].includes(f.status)).length,
      tasks_overdue: d.tasks.filter((t) => t.status === "pending" && t.due_at < nowIso).length,
    },
    dailyLeads,
    conversionsByDay,
    funnel,
    sources,
    attendants,
    departments,
    followupStatus,
    aiVsHuman: [
      { name: "IA", value: ai },
      { name: "Humano", value: human },
      { name: "Não atribuído", value: unassigned },
    ],
    hourly,
    lostReasons,
    revenue,
    campaigns,
    agents,
    spend: null,
  };
}
