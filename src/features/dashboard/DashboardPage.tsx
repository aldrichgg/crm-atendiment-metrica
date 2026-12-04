import { useMemo, useState } from "react";
import { format } from "date-fns";
import { useQuery } from "@tanstack/react-query";
import { Area, AreaChart, Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis, CartesianGrid } from "recharts";
import { AlertTriangle, Bot, CheckCircle2, Clock, DollarSign, Hourglass, ListTodo, MessageSquareText, Repeat2, Send, Sparkles, Target, TrendingUp, Trophy, User, UserPlus, Users, XCircle, CalendarRange } from "lucide-react";
import { useSession } from "@/app/session";
import { repo } from "@/services";
import { rangeFromPreset, type DateRange, type RangePreset, type DashboardFilters } from "@/services/analytics";
import { qk, useTeam } from "@/hooks/queries";
import { ScrollPage } from "@/components/layout/AppShell";
import { ChartCard, MetricCard, PageHeader, Card } from "@/components/common/Cards";
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/common/States";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/primitives";
import { ChartTooltip, Legend, SERIES, axisProps, gridProps, hoverCursor } from "@/components/charts/ChartKit";
import { dateTime, duration, int, money, moneyCompact, pct } from "@/lib/format";
import { cn } from "@/lib/utils";

const PRESETS: { key: RangePreset; label: string }[] = [
  { key: "today", label: "Hoje" },
  { key: "yesterday", label: "Ontem" },
  { key: "7d", label: "7 dias" },
  { key: "30d", label: "30 dias" },
  { key: "month", label: "Este mês" },
  { key: "prev_month", label: "Mês anterior" },
];

const SOURCES = ["Meta Ads", "Google", "Orgânico", "Indicação", "Site", "Manual", "Não informado"];

export function PeriodFilter({ range, onChange }: { range: DateRange; onChange: (r: DateRange) => void }) {
  // Data no fuso local: cortar o ISO (UTC) mostrava o dia seguinte depois das 21h.
  const day = (iso: string) => format(new Date(iso), "yyyy-MM-dd");
  const [from, setFrom] = useState(day(range.from));
  const [to, setTo] = useState(day(range.to));
  return (
    <div className="flex flex-wrap items-center gap-1">
      <div className="inline-flex flex-wrap rounded-sm bg-surface-elevated p-0.5">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            onClick={() => onChange(rangeFromPreset(p.key))}
            className={cn("h-7 rounded-[6px] px-2.5 text-xs font-medium text-muted-foreground transition-colors", range.preset === p.key && "bg-surface text-foreground shadow-soft")}
          >
            {p.label}
          </button>
        ))}
      </div>
      <Popover
        onOpenChange={(open) => {
          if (!open) return;
          setFrom(day(range.from));
          setTo(day(range.to));
        }}
      >
        <PopoverTrigger asChild>
          <Button size="sm" variant={range.preset === "custom" ? "secondary" : "ghost"}>
            <CalendarRange /> Personalizado
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-64 space-y-2">
          <div className="space-y-1">
            <Label>De</Label>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Até</Label>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <Button
            size="sm"
            className="w-full"
            disabled={!from || !to || from > to}
            onClick={() => onChange({ preset: "custom", from: new Date(`${from}T00:00:00`).toISOString(), to: new Date(`${to}T23:59:59`).toISOString() })}
          >
            Aplicar
          </Button>
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function useDashboard(range: DateRange, filters: DashboardFilters) {
  const { ctx } = useSession();
  return useQuery({
    queryKey: [...qk.dashboard(ctx.orgId, range), filters],
    queryFn: () => repo.getDashboard(ctx, range, filters),
    placeholderData: (p) => p,
  });
}

function NoData({ text = "Sem dados no período selecionado." }: { text?: string }) {
  return <div className="flex h-full min-h-[180px] items-center justify-center text-xs text-muted-foreground">{text}</div>;
}

export function DashboardPage() {
  const [range, setRange] = useState<DateRange>(() => rangeFromPreset("30d"));
  const [filters, setFilters] = useState<DashboardFilters>({});
  const team = useTeam();
  const q = useDashboard(range, filters);
  const d = q.data;
  const k = d?.kpis;

  const funnelMax = useMemo(() => Math.max(1, ...(d?.funnel.map((f) => f.count) ?? [1])), [d]);
  const hasAny = (arr?: { [k: string]: unknown }[], key?: string) => !!arr?.some((r) => Object.entries(r).some(([kk, v]) => (key ? kk === key : true) && typeof v === "number" && v > 0));

  return (
    <ScrollPage>
      <PageHeader
        title="Visão geral"
        description={
          <span className="flex flex-wrap items-center gap-2">
            Inteligência comercial e de atendimento
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <PeriodFilter range={range} onChange={setRange} />
          <div className="ml-auto flex flex-wrap gap-2">
            <Select value={filters.assigneeId ?? "all"} onValueChange={(v) => setFilters((f) => ({ ...f, assigneeId: v === "all" ? undefined : v }))}>
              <SelectTrigger className="h-8 w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os atendentes</SelectItem>
                {team.data?.map((m) => (
                  <SelectItem key={m.user_id} value={m.user_id}>
                    {m.profile.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={filters.source ?? "all"} onValueChange={(v) => setFilters((f) => ({ ...f, source: v === "all" ? undefined : v }))}>
              <SelectTrigger className="h-8 w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as origens</SelectItem>
                {SOURCES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value="whatsapp" disabled>
              <SelectTrigger className="h-8 w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="whatsapp">WhatsApp</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </PageHeader>

      <div className="space-y-4 p-4 md:p-6">
        {q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : !d || !k ? (
          <LoadingSkeleton variant="cards" rows={12} />
        ) : (
          <>
            <section aria-label="Indicadores" className={cn("grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6 transition-opacity", q.isFetching && "opacity-70")}>
              <MetricCard label="Novos leads" value={int(k.new_leads)} hint={`${int(k.total_leads)} contatos no total`} icon={UserPlus} tone="primary" definition="Contatos criados no período." />
              <MetricCard label="Leads qualificados" value={int(k.qualified_leads)} icon={Sparkles} tone="primary" definition="Oportunidades criadas no período na etapa 'Lead qualificado' ou adiante." />
              <MetricCard label="Conversões" value={int(k.conversions)} hint={k.conversion_rate === null ? "Sem fechamentos no período" : `Taxa ${pct(k.conversion_rate)}`} icon={Trophy} tone="success" definition="Taxa = conversões ÷ (conversões + perdas) no período." />
              <MetricCard label="Valor convertido" value={money(k.won_value)} icon={DollarSign} tone="success" definition="Soma do valor estimado das oportunidades ganhas no período." />
              <MetricCard label="Valor do pipeline" value={moneyCompact(k.pipeline_value)} hint="Oportunidades em aberto" icon={TrendingUp} tone="accent" />
              <MetricCard label="Encaminhados ao especialista" value={int(k.forwarded_specialist)} icon={Send} tone="accent" definition="Oportunidades atualmente na etapa 'Encaminhado ao especialista'." />
              <MetricCard label="Atendimentos abertos" value={int(k.open_conversations)} hint="Agora" icon={MessageSquareText} definition="Situação atual; não muda com o período escolhido." />
              <MetricCard label="Aguardando resposta" value={int(k.waiting_reply)} icon={Hourglass} tone={k.waiting_reply > 0 ? "warning" : "default"} hint="Agora" definition="Conversas abertas cuja última mensagem é do cliente. Situação atual; não muda com o período escolhido." />
              <MetricCard label="Atendimentos por IA" value={int(k.ai_conversations)} hint="Agora" icon={Bot} tone="primary" definition="Conversas abertas com a IA. Situação atual; não muda com o período escolhido." />
              <MetricCard label="Atendimentos humanos" value={int(k.human_conversations)} hint="Agora" icon={User} definition="Conversas abertas com um atendente. Situação atual; não muda com o período escolhido." />
              <MetricCard label="Finalizados" value={int(k.resolved_conversations)} icon={CheckCircle2} />
              <MetricCard label="1ª resposta (média)" value={duration(k.avg_first_response_sec)} icon={Clock} definition="Intervalo entre a 1ª mensagem do cliente e a 1ª resposta (IA ou humano), em conversas abertas no período." />
              <MetricCard label="Follow-ups pendentes" value={int(k.followups_pending)} icon={Repeat2} tone={k.followups_pending ? "warning" : "default"} />
              <MetricCard label="Tarefas vencidas" value={int(k.tasks_overdue)} icon={ListTodo} tone={k.tasks_overdue ? "danger" : "default"} />
              <MetricCard label="Leads perdidos" value={int(k.lost)} icon={XCircle} tone={k.lost ? "danger" : "default"} />
              <MetricCard label="Tempo médio de atendimento" value="—" hint="Em breve" icon={Clock} definition="Ainda não calculado." />
            </section>

            <div className="grid gap-4 xl:grid-cols-3">
              <ChartCard title="Evolução diária de leads" description="Novos leads e leads qualificados" className="xl:col-span-2" actions={<Legend items={[{ label: "Leads", color: SERIES[0] }, { label: "Qualificados", color: SERIES[1] }]} />}>
                {hasAny(d.dailyLeads) ? (
                  <ResponsiveContainer width="100%" height={240}>
                    <AreaChart data={d.dailyLeads} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
                      <defs>
                        <linearGradient id="gLeads" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0" stopColor="var(--chart-1)" stopOpacity={0.28} />
                          <stop offset="1" stopColor="var(--chart-1)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="date" {...axisProps} minTickGap={24} />
                      <YAxis {...axisProps} allowDecimals={false} />
                      <RTooltip content={<ChartTooltip />} cursor={{ stroke: "var(--chart-axis)", strokeDasharray: "3 3" }} />
                      <Area type="monotone" dataKey="leads" name="Leads" stroke="var(--chart-1)" strokeWidth={2} fill="url(#gLeads)" activeDot={{ r: 4, strokeWidth: 2, stroke: "rgb(var(--surface))" }} />
                      <Area type="monotone" dataKey="qualified" name="Qualificados" stroke="var(--chart-2)" strokeWidth={2} fill="transparent" activeDot={{ r: 4, strokeWidth: 2, stroke: "rgb(var(--surface))" }} />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <NoData />
                )}
              </ChartCard>

              <ChartCard title="Atendimento humano × IA" description="Conversas com atividade no período">
                {d.aiVsHuman.some((x) => x.value > 0) ? (
                  <div className="flex h-[240px] flex-col">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={d.aiVsHuman} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="82%" paddingAngle={2} stroke="rgb(var(--surface))" strokeWidth={2}>
                          {d.aiVsHuman.map((_, i) => (
                            <Cell key={i} fill={SERIES[i]} />
                          ))}
                        </Pie>
                        <RTooltip content={<ChartTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>
                    <Legend className="justify-center" items={d.aiVsHuman.map((x, i) => ({ label: `${x.name} · ${x.value}`, color: SERIES[i]! }))} />
                  </div>
                ) : (
                  <NoData />
                )}
              </ChartCard>
            </div>

            <div className="grid gap-4 xl:grid-cols-3">
              <ChartCard title="Funil comercial" description="Oportunidades que alcançaram cada etapa (estado atual)">
                <div className="space-y-1.5 px-2 pt-2">
                  {d.funnel.map((f) => (
                    <div key={f.stage} className="group">
                      <div className="flex items-center justify-between text-xs">
                        <span className="truncate text-muted-foreground group-hover:text-foreground">{f.stage}</span>
                        <span className="num font-semibold">{f.count}</span>
                      </div>
                      <div className="mt-0.5 h-1.5 rounded-full bg-surface-elevated">
                        <div className="h-full rounded-full bg-[var(--chart-1)] transition-all" style={{ width: `${(f.count / funnelMax) * 100}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </ChartCard>

              <ChartCard title="Conversões por período" description="Ganhos e perdas por dia" actions={<Legend items={[{ label: "Ganhos", color: SERIES[0] }, { label: "Perdas", color: SERIES[2] }]} />}>
                {hasAny(d.conversionsByDay) ? (
                  <ResponsiveContainer width="100%" height={230}>
                    <BarChart data={d.conversionsByDay} margin={{ top: 10, right: 8, left: -24, bottom: 0 }} barGap={2}>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="date" {...axisProps} minTickGap={20} />
                      <YAxis {...axisProps} allowDecimals={false} />
                      <RTooltip content={<ChartTooltip />} cursor={hoverCursor} />
                      <Bar dataKey="won" name="Ganhos" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={10} />
                      <Bar dataKey="lost" name="Perdas" fill="var(--chart-3)" radius={[4, 4, 0, 0]} maxBarSize={10} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <NoData />
                )}
              </ChartCard>

              <ChartCard title="Origem dos leads" description="Leads e conversões por origem" actions={<Legend items={[{ label: "Leads", color: SERIES[0] }, { label: "Conversões", color: SERIES[1] }]} />}>
                {d.sources.length ? (
                  <ResponsiveContainer width="100%" height={230}>
                    <BarChart data={d.sources} layout="vertical" margin={{ top: 4, right: 12, left: 8, bottom: 0 }} barGap={2}>
                      <XAxis type="number" {...axisProps} allowDecimals={false} />
                      <YAxis type="category" dataKey="source" {...axisProps} width={74} />
                      <RTooltip content={<ChartTooltip />} cursor={hoverCursor} />
                      <Bar dataKey="leads" name="Leads" fill="var(--chart-1)" radius={[0, 4, 4, 0]} maxBarSize={9} />
                      <Bar dataKey="conversions" name="Conversões" fill="var(--chart-2)" radius={[0, 4, 4, 0]} maxBarSize={9} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <NoData />
                )}
              </ChartCard>
            </div>

            <div className="grid gap-4 xl:grid-cols-3">
              <ChartCard title="Evolução de receita registrada" description="Valor das oportunidades ganhas" className="xl:col-span-2">
                {hasAny(d.revenue, "value") ? (
                  <ResponsiveContainer width="100%" height={220}>
                    <AreaChart data={d.revenue} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="gRev" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0" stopColor="var(--chart-1)" stopOpacity={0.25} />
                          <stop offset="1" stopColor="var(--chart-1)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="date" {...axisProps} minTickGap={24} />
                      <YAxis {...axisProps} tickFormatter={(v: number) => moneyCompact(v)} width={64} />
                      <RTooltip content={<ChartTooltip format={money} />} cursor={{ stroke: "var(--chart-axis)", strokeDasharray: "3 3" }} />
                      <Area type="stepAfter" dataKey="value" name="Receita" stroke="var(--chart-1)" strokeWidth={2} fill="url(#gRev)" />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <NoData text="Nenhuma conversão registrada no período." />
                )}
              </ChartCard>
              <ChartCard title="Motivos de perda">
                {d.lostReasons.length ? (
                  <div className="space-y-2 px-2 pt-2">
                    {d.lostReasons.map((r) => (
                      <div key={r.reason} className="flex items-center gap-2 text-xs">
                        <span className="w-40 truncate text-muted-foreground">{r.reason}</span>
                        <div className="h-1.5 flex-1 rounded-full bg-surface-elevated">
                          <div className="h-full rounded-full bg-[var(--chart-3)]" style={{ width: `${(r.count / d.lostReasons[0]!.count) * 100}%` }} />
                        </div>
                        <span className="num w-6 text-right font-semibold">{r.count}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <NoData text="Nenhuma perda registrada no período." />
                )}
              </ChartCard>
            </div>

            <div className="grid gap-4 xl:grid-cols-3">
              <ChartCard title="Horários com maior volume" description="Mensagens por hora do dia" className="xl:col-span-2">
                {hasAny(d.hourly, "messages") ? (
                  <ResponsiveContainer width="100%" height={200}>
                    <BarChart data={d.hourly} margin={{ top: 10, right: 8, left: -24, bottom: 0 }}>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="hour" {...axisProps} interval={2} />
                      <YAxis {...axisProps} allowDecimals={false} />
                      <RTooltip content={<ChartTooltip />} cursor={hoverCursor} />
                      <Bar dataKey="messages" name="Mensagens" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={14} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <NoData />
                )}
              </ChartCard>
              <ChartCard title="Desempenho dos atendentes" description="Conversas humanas e finalizadas" actions={<Legend items={[{ label: "Em atendimento", color: SERIES[0] }, { label: "Finalizadas", color: SERIES[1] }]} />}>
                {d.attendants.length ? (
                  <ResponsiveContainer width="100%" height={200}>
                    <BarChart data={d.attendants} margin={{ top: 10, right: 8, left: -24, bottom: 0 }} barGap={2}>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="name" {...axisProps} />
                      <YAxis {...axisProps} allowDecimals={false} />
                      <RTooltip content={<ChartTooltip />} cursor={hoverCursor} />
                      <Bar dataKey="conversations" name="Em atendimento" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={12} />
                      <Bar dataKey="resolved" name="Finalizadas" fill="var(--chart-2)" radius={[4, 4, 0, 0]} maxBarSize={12} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <NoData />
                )}
              </ChartCard>
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
              <Card>
                <div className="px-4 pt-3.5">
                  <h3 className="text-[13px] font-semibold">Performance de campanhas</h3>
                  <p className="text-xs text-muted-foreground">Leads com UTM de campanha criados no período</p>
                </div>
                {d.campaigns.length ? (
                  <div className="overflow-x-auto p-2">
                    <table className="w-full text-[13px]">
                      <thead>
                        <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                          <th className="px-2 py-2 font-medium">Campanha</th>
                          <th className="px-2 py-2 text-right font-medium">Leads</th>
                          <th className="px-2 py-2 text-right font-medium">Qualif.</th>
                          <th className="px-2 py-2 text-right font-medium">Conv.</th>
                          <th className="px-2 py-2 text-right font-medium">Custo/lead</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.campaigns.map((c) => (
                          <tr key={c.campaign} className="border-t border-border/60">
                            <td className="px-2 py-2 font-mono text-xs">{c.campaign}</td>
                            <td className="num px-2 py-2 text-right">{c.leads}</td>
                            <td className="num px-2 py-2 text-right">{c.qualified}</td>
                            <td className="num px-2 py-2 text-right">{c.conversions}</td>
                            <td className="px-2 py-2 text-right text-xs text-muted-foreground">sem dados</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="flex items-center gap-1.5 px-2 pt-2 text-[11px] text-muted-foreground">
                      <AlertTriangle className="h-3 w-3" /> Custos não são exibidos: não há dados reais de investimento conectados (Meta Ads).
                    </p>
                  </div>
                ) : (
                  <EmptyState compact icon={Target} title="Sem campanhas no período" description="Leads com utm_campaign aparecerão aqui." />
                )}
              </Card>
              <Card>
                <div className="px-4 pt-3.5">
                  <h3 className="text-[13px] font-semibold">Performance dos agentes de IA</h3>
                  <p className="text-xs text-muted-foreground">Execução automática · métricas registradas no CRM</p>
                </div>
                <div className="space-y-2 p-4">
                  {d.agents.length === 0 && <EmptyState compact icon={Bot} title="Nenhum agente" />}
                  {d.agents.map((a) => (
                    <div key={a.name} className="grid grid-cols-3 gap-2 rounded-sm border border-border p-3">
                      <div className="col-span-3 flex items-center gap-2 text-[13px] font-medium">
                        <Bot className="h-4 w-4 text-primary dark:text-[#b48af7]" /> {a.name}
                      </div>
                      {[
                        ["Conversas", a.handled],
                        ["Qualificados", a.qualified],
                        ["Encaminhados", a.forwarded],
                      ].map(([l, v]) => (
                        <div key={l as string}>
                          <div className="text-[11px] text-muted-foreground">{l}</div>
                          <div className="num text-lg font-semibold">{v}</div>
                        </div>
                      ))}
                    </div>
                  ))}
                  <div className="flex items-center gap-2 rounded-sm bg-surface-elevated px-3 py-2 text-xs text-muted-foreground">
                    <Users className="h-3.5 w-3.5" /> Distribuição por etapa disponível no CRM / Pipeline.
                  </div>
                </div>
              </Card>
            </div>

            <p className="text-[11px] text-muted-foreground">
              Gerado em {dateTime(d.generated_at)}
            </p>
          </>
        )}
      </div>
    </ScrollPage>
  );
}
