import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, BookOpen, Clock, Database, FileText, Lock, MessageCircle, Pause, Play, Shield, Workflow } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from "recharts";
import { useSession } from "@/app/session";
import { repo } from "@/services";
import { useConnections, useDepartments } from "@/hooks/queries";
import { ScrollPage } from "@/components/layout/AppShell";
import { Card, ChartCard, Field, MetricCard, SectionTitle } from "@/components/common/Cards";
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/common/States";
import { AgentAvatar, UserAvatar } from "@/components/common/UserAvatar";
import { ActivityTimeline } from "@/components/common/ActivityTimeline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge, Label, Switch, Tooltip } from "@/components/ui/primitives";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ChartTooltip, axisProps, gridProps, hoverCursor } from "@/components/charts/ChartKit";
import { int, listTime, relative } from "@/lib/format";
import { AGENT_STATUS } from "./AgentsPage";

function Unsupported({ children }: { children: React.ReactNode }) {
  return (
    <Tooltip content="Requer endpoint autorizado no backend (POST /webhook/crm/update-agent-status). Ainda não implementado.">
      <span className="inline-flex">{children}</span>
    </Tooltip>
  );
}

const NODES = ["Webhook", "If1", "PARSE", "GET_USER", "CREATE_USER", "SET_USER", "GET_ATENDIMENTO", "SET_ATENDIMENTO", "SWITCH_PRINCIPAL", "LIGA-DESLIGA", "Switch1", "ON_AGENT", "OFF_AGENT", "RECEPCIONISTA", "AGENTE_OFF", "Enviar texto", "Enviar texto1", "encaminhamento_especialista", "CREATE_FOLLOWUP", "GET_FOLLOWUP", "UPDATE_FOLLOWP", "FOLLOWUP", "Postgres Chat Memory", "Supabase Vector Store", "AUDIO", "IMAGEM"];

export function AgentPage() {
  const { agentId = "" } = useParams();
  const { ctx } = useSession();
  const agent = useQuery({ queryKey: ["agents", ctx.orgId, agentId], queryFn: () => repo.getAgent(ctx, agentId) });
  const convs = useQuery({ queryKey: ["conversations", ctx.orgId, { tab: "ai" }], queryFn: () => repo.listConversations(ctx, { tab: "ai" }) });
  const disabled = useQuery({ queryKey: ["contacts", ctx.orgId, "ai-off"], queryFn: () => repo.listContacts(ctx, { aiStatus: "off", page: 1, pageSize: 50, sort: { field: "last_interaction_at", dir: "desc" } }) });
  const acts = useQuery({ queryKey: ["activities", ctx.orgId, "agent"], queryFn: () => repo.listActivities(ctx, { limit: 30 }) });
  const deps = useDepartments();
  const conns = useConnections();

  if (agent.isError) return <ErrorState error={agent.error} onRetry={() => agent.refetch()} />;
  const a = agent.data;
  if (!a) return <LoadingSkeleton rows={6} className="p-6" />;
  const st = AGENT_STATUS[a.status];
  const perf = [
    { name: "Atendidos", value: a.stats.handled_total },
    { name: "Qualificados", value: a.stats.qualified_leads },
    { name: "Encaminhados", value: a.stats.forwarded_to_specialist },
  ];

  return (
    <ScrollPage>
      <div className="relative overflow-hidden border-b border-border">
        <div className="pointer-events-none absolute -right-24 -top-32 h-80 w-80 rounded-full bg-brand-gradient opacity-20 blur-3xl" />
        <div className="relative px-4 py-5 md:px-6">
          <Link to="/app/agents" className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" /> Agentes de IA
          </Link>
          <div className="flex flex-wrap items-center gap-4">
            <AgentAvatar size={56} pulse={a.status === "active"} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight">{a.name}</h1>
                <Badge variant={st.variant}>{st.label}</Badge>
              </div>
              <p className="mt-0.5 max-w-2xl text-[13px] text-muted-foreground">{a.description}</p>
            </div>
            <div className="flex gap-2">
              <Unsupported>
                <Button size="sm" variant="secondary" disabled>
                  {a.status === "active" ? <Pause /> : <Play />} {a.status === "active" ? "Pausar agente" : "Ativar agente"}
                </Button>
              </Unsupported>
            </div>
          </div>
        </div>
      </div>

      <Tabs defaultValue="overview" className="px-4 md:px-6">
        <TabsList variant="line" className="mt-2 overflow-x-auto">
          <TabsTrigger value="overview">Visão geral</TabsTrigger>
          <TabsTrigger value="conversations">Conversas</TabsTrigger>
          <TabsTrigger value="performance">Desempenho</TabsTrigger>
          <TabsTrigger value="history">Histórico</TabsTrigger>
          <TabsTrigger value="kb">Base de conhecimento</TabsTrigger>
          <TabsTrigger value="settings">Configurações</TabsTrigger>
          <TabsTrigger value="integrations">Integrações</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4 py-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <MetricCard label="Conversas ativas" value={int(a.stats.active_conversations)} tone="primary" />
            <MetricCard label="Atendimentos" value={int(a.stats.handled_total)} />
            <MetricCard label="Leads qualificados" value={int(a.stats.qualified_leads)} tone="primary" />
            <MetricCard label="Encaminhamentos" value={int(a.stats.forwarded_to_specialist)} tone="accent" />
            <MetricCard label="Contatos com IA desativada" value={int(a.stats.contacts_ai_disabled)} />
            <MetricCard label="Falhas (7 dias)" value={int(a.stats.failures_7d)} tone={a.stats.failures_7d ? "danger" : "default"} />
          </div>
          <Card className="grid grid-cols-2 gap-4 p-4 md:grid-cols-4">
            <Field label="Workflow associado">{a.n8n_workflow_name}</Field>
            <Field label="ID do workflow"><code className="font-mono text-xs">{a.n8n_workflow_id}</code></Field>
            <Field label="Canal">{conns.data?.find((c) => c.id === a.connection_id)?.name ?? "—"}</Field>
            <Field label="Departamento">{deps.data?.find((d) => d.id === a.department_id)?.name ?? "—"}</Field>
            <Field label="Função">{a.role_label}</Field>
            <Field label="Última atividade">{relative(a.last_activity_at)}</Field>
            <Field label="Controle de IA por contato">contatos_agente.agente (recepcionista / off)</Field>
            <Field label="Memória">Postgres Chat Memory (separada do histórico do CRM)</Field>
          </Card>
        </TabsContent>

        <TabsContent value="conversations" className="space-y-4 py-4">
          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <div className="px-4 pt-3.5"><SectionTitle>Em atendimento pela IA</SectionTitle></div>
              <div className="p-2">
                {convs.data?.items.length === 0 && <EmptyState compact icon={MessageCircle} title="Nenhuma conversa com IA ativa" />}
                {convs.data?.items.map((c) => (
                  <Link key={c.id} to={`/app/inbox/${c.id}`} className="flex items-center gap-2.5 rounded-sm px-2 py-2 hover:bg-surface-elevated">
                    <UserAvatar name={c.contact.name} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium">{c.contact.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{c.last_message_preview}</span>
                    </span>
                    <span className="text-[11px] text-muted-foreground">{listTime(c.last_message_at)}</span>
                  </Link>
                ))}
              </div>
            </Card>
            <Card>
              <div className="px-4 pt-3.5"><SectionTitle>Contatos com IA desativada</SectionTitle></div>
              <div className="p-2">
                {disabled.data?.items.map((c) => (
                  <Link key={c.id} to={`/app/contacts/${c.id}`} className="flex items-center gap-2.5 rounded-sm px-2 py-2 hover:bg-surface-elevated">
                    <UserAvatar name={c.name} size="sm" />
                    <span className="flex-1 truncate text-[13px]">{c.name}</span>
                    <span className="text-[11px] text-muted-foreground">{relative(c.last_interaction_at)}</span>
                  </Link>
                ))}
              </div>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="performance" className="py-4">
          <ChartCard title="Resultado do agente" description="Totais acumulados registrados no CRM">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={perf} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="name" {...axisProps} />
                <YAxis {...axisProps} allowDecimals={false} />
                <RTooltip content={<ChartTooltip />} cursor={hoverCursor} />
                <Bar dataKey="value" name="Total" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </TabsContent>

        <TabsContent value="history" className="py-4">
          <Card className="p-4">
            <ActivityTimeline items={(acts.data ?? []).filter((x) => ["takeover", "release_ai", "transfer", "specialist_forwarded"].includes(x.type))} />
          </Card>
        </TabsContent>

        <TabsContent value="kb" className="space-y-3 py-4">
          <div className="flex items-start gap-2 rounded-sm border border-border bg-surface p-3 text-xs text-muted-foreground">
            <Database className="mt-0.5 h-4 w-4 shrink-0" /> Base vetorial no Supabase (Supabase Vector Store), consultada pelo agente no n8n. Somente leitura nesta versão.
          </div>
          {a.knowledge_base.map((k) => (
            <Card key={k.title} className="flex items-center gap-3 p-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-sm bg-primary/10 text-primary dark:text-[#b48af7]">
                <BookOpen className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium">{k.title}</div>
                <div className="text-[11px] text-muted-foreground">{k.kind}</div>
              </div>
              <span className="text-xs text-muted-foreground">Atualizado {relative(k.updated_at)}</span>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="settings" className="space-y-4 py-4">
          <div className="flex items-start gap-2 rounded-sm border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            Alterações administrativas no agente exigem integração específica e autorizada com o n8n. Nada abaixo altera o workflow de produção nesta versão.
          </div>
          <Card className="space-y-4 p-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1">
                <Label>Nome de exibição</Label>
                <Input defaultValue={a.name} disabled={!a.capabilities.rename} />
              </div>
              <div className="space-y-1">
                <Label>Horário de atuação</Label>
                <Input defaultValue="24 horas, todos os dias" disabled={!a.capabilities.edit_schedule} />
              </div>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-sm border border-border p-3">
              <div>
                <div className="text-[13px] font-medium">Transferir ao especialista quando o lead for qualificado</div>
                <div className="text-xs text-muted-foreground">Executado pelo nó encaminhamento_especialista e pelo workflow tyhmxljITs1dmAkP.</div>
              </div>
              <Switch checked disabled />
            </div>
            <div className="flex items-center justify-between gap-4 rounded-sm border border-border p-3">
              <div>
                <div className="flex items-center gap-1.5 text-[13px] font-medium"><Lock className="h-3.5 w-3.5" /> Prompt de produção</div>
                <div className="text-xs text-muted-foreground">Bloqueado. Alterações no prompt do agente RECEPCIONISTA exigem autorização e processo de publicação.</div>
              </div>
              <Badge variant="outline">Somente leitura</Badge>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="integrations" className="space-y-3 py-4">
          <Card className="p-4">
            <SectionTitle>Nós relevantes do workflow</SectionTitle>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {NODES.map((n) => (
                <code key={n} className="rounded-[6px] border border-border bg-surface-elevated px-1.5 py-0.5 font-mono text-[11px]">
                  {n}
                </code>
              ))}
            </div>
          </Card>
          {[
            { icon: Workflow, t: "n8n", d: `${a.n8n_workflow_name} (${a.n8n_workflow_id}) — preservado, não substituído.` },
            { icon: MessageCircle, t: "Evolution API", d: "Envio/recebimento de mensagens via n8n. Chave nunca exposta ao navegador." },
            { icon: Shield, t: "OpenAI", d: "Credencial gerenciada no n8n." },
            { icon: Clock, t: "Redis", d: "Agrupamento de mensagens e sessões no backend." },
            { icon: FileText, t: "Supabase", d: "contatos_agente, follow_up, memória PostgreSQL e documentos vetoriais." },
          ].map((x) => (
            <Card key={x.t} className="flex items-center gap-3 p-3">
              <x.icon className="h-4 w-4 text-muted-foreground" />
              <div>
                <div className="text-[13px] font-medium">{x.t}</div>
                <div className="text-xs text-muted-foreground">{x.d}</div>
              </div>
            </Card>
          ))}
        </TabsContent>
      </Tabs>
    </ScrollPage>
  );
}
