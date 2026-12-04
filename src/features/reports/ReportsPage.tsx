import { useState } from "react";
import { BarChart3, Bot, Building2, Clock, Download, Headphones, Megaphone, Repeat2, Target, TrendingUp, Users, XCircle } from "lucide-react";
import { useSession } from "@/app/session";
import { rangeFromPreset, type DateRange } from "@/services/analytics";
import { ScrollPage } from "@/components/layout/AppShell";
import { Card, PageHeader } from "@/components/common/Cards";
import { PermissionGuard } from "@/components/common/Guards";
import { LoadingSkeleton } from "@/components/common/States";
import { Button } from "@/components/ui/button";
import { downloadText, toCsv } from "@/lib/csv";
import { dateTime, duration, pct } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PeriodFilter, useDashboard } from "@/features/dashboard/DashboardPage";

const REPORTS = [
  { key: "attendance", label: "Atendimento", icon: Headphones, entity: "Conversas" },
  { key: "commercial", label: "Comercial", icon: TrendingUp, entity: "Oportunidades" },
  { key: "leads", label: "Leads", icon: Users, entity: "Contatos" },
  { key: "conversions", label: "Conversões", icon: Target, entity: "Oportunidades" },
  { key: "agents", label: "Agentes de IA", icon: Bot, entity: "Conversas" },
  { key: "attendants", label: "Atendentes", icon: Users, entity: "Conversas" },
  { key: "departments", label: "Departamentos", icon: Building2, entity: "Conversas" },
  { key: "followups", label: "Follow-ups", icon: Repeat2, entity: "Follow-ups" },
  { key: "response", label: "Tempo de resposta", icon: Clock, entity: "Mensagens" },
  { key: "sources", label: "Origem de leads", icon: Megaphone, entity: "Contatos" },
  { key: "campaigns", label: "Campanhas", icon: Megaphone, entity: "Contatos" },
  { key: "lost", label: "Motivos de perda", icon: XCircle, entity: "Oportunidades" },
] as const;

export function ReportsPage() {
  const { org } = useSession();
  const [range, setRange] = useState<DateRange>(() => rangeFromPreset("30d"));
  const [active, setActive] = useState<(typeof REPORTS)[number]["key"]>("attendance");
  const q = useDashboard(range, {});
  const d = q.data;
  const rep = REPORTS.find((r) => r.key === active)!;

  const table: { headers: { key: string; label: string }[]; rows: Record<string, unknown>[] } | null = !d
    ? null
    : (() => {
        switch (active) {
          case "attendance":
            return { headers: [{ key: "m", label: "Métrica" }, { key: "v", label: "Valor" }], rows: [
              { m: "Atendimentos abertos (agora)", v: d.kpis.open_conversations },
              { m: "Finalizados no período", v: d.kpis.resolved_conversations },
              { m: "Aguardando resposta (agora)", v: d.kpis.waiting_reply },
              { m: "Em atendimento por IA (agora)", v: d.kpis.ai_conversations },
              { m: "Em atendimento humano (agora)", v: d.kpis.human_conversations },
            ] };
          case "commercial":
            return { headers: [{ key: "m", label: "Métrica" }, { key: "v", label: "Valor" }], rows: [
              { m: "Novos leads no período", v: d.kpis.new_leads },
              { m: "Leads qualificados no período", v: d.kpis.qualified_leads },
              { m: "Encaminhados ao especialista (agora)", v: d.kpis.forwarded_specialist },
              { m: "Valor em pipeline aberto (R$)", v: d.kpis.pipeline_value },
              ...d.funnel.map((f) => ({ m: `Etapa: ${f.stage}`, v: f.count })),
            ] };
          case "conversions":
            return { headers: [{ key: "m", label: "Métrica" }, { key: "v", label: "Valor" }], rows: [
              { m: "Conversões no período", v: d.kpis.conversions },
              { m: "Perdas no período", v: d.kpis.lost },
              { m: "Taxa de conversão", v: d.kpis.conversion_rate === null ? "—" : pct(d.kpis.conversion_rate) },
              { m: "Valor convertido (R$)", v: d.kpis.won_value },
            ] };
          case "leads":
            return { headers: [{ key: "date", label: "Data" }, { key: "leads", label: "Novos leads" }, { key: "qualified", label: "Qualificados" }], rows: d.dailyLeads };
          case "sources":
            return { headers: [{ key: "source", label: "Origem" }, { key: "leads", label: "Leads" }, { key: "conversions", label: "Conversões" }], rows: d.sources };
          case "campaigns":
            return { headers: [{ key: "campaign", label: "Campanha" }, { key: "leads", label: "Leads" }, { key: "qualified", label: "Qualificados" }, { key: "conversions", label: "Conversões" }], rows: d.campaigns };
          case "departments":
            return { headers: [{ key: "name", label: "Departamento" }, { key: "conversations", label: "Em aberto" }, { key: "resolved", label: "Finalizadas" }], rows: d.departments };
          case "attendants":
            return { headers: [{ key: "name", label: "Atendente" }, { key: "conversations", label: "Em atendimento" }, { key: "resolved", label: "Finalizadas" }], rows: d.attendants };
          case "agents":
            return { headers: [{ key: "name", label: "Agente" }, { key: "handled", label: "Conversas" }, { key: "qualified", label: "Qualificados" }, { key: "forwarded", label: "Encaminhados" }], rows: d.agents };
          case "followups":
            return { headers: [{ key: "m", label: "Métrica" }, { key: "v", label: "Valor" }], rows: d.followupStatus.map((f) => ({ m: f.status, v: f.count })) };
          case "response":
            return { headers: [{ key: "m", label: "Métrica" }, { key: "v", label: "Valor" }], rows: [{ m: "Tempo médio de 1ª resposta", v: duration(d.kpis.avg_first_response_sec) }] };
          case "lost":
            return { headers: [{ key: "reason", label: "Motivo" }, { key: "count", label: "Quantidade" }], rows: d.lostReasons };
        }
      })();

  const exportCsv = () => {
    if (!table) return;
    const meta = `# Metrica CRM — Relatório ${rep.label}\n# Organização: ${org?.name}\n# Período: ${dateTime(range.from)} a ${dateTime(range.to)}\n# Gerado em: ${dateTime(new Date().toISOString())}\n`;
    downloadText(`relatorio-${rep.key}-${new Date().toISOString().slice(0, 10)}.csv`, meta + toCsv(table.rows, table.headers));
  };

  return (
    <ScrollPage>
      <PageHeader title="Relatórios" description={`Organização: ${org?.name}`}>
        <PeriodFilter range={range} onChange={setRange} />
      </PageHeader>
      <div className="grid gap-4 p-4 md:p-6 lg:grid-cols-[240px_1fr]">
        <nav className="space-y-0.5">
          {REPORTS.map((r) => (
            <button key={r.key} onClick={() => setActive(r.key)} className={cn("flex w-full items-center gap-2 rounded-sm px-2.5 py-2 text-left text-[13px] text-muted-foreground hover:bg-surface-elevated hover:text-foreground", active === r.key && "bg-selected text-foreground")}>
              <r.icon className="h-4 w-4" /> {r.label}
            </button>
          ))}
        </nav>
        <Card>
          <div className="flex flex-wrap items-center gap-2 border-b border-border p-4">
            <div className="min-w-0 flex-1">
              <h2 className="flex items-center gap-2 text-[15px] font-semibold">
                <BarChart3 className="h-4 w-4 text-primary dark:text-[#b48af7]" /> Relatório: {rep.label}
              </h2>
              <p className="text-xs text-muted-foreground">
                Entidade base: {rep.entity} · {dateTime(range.from)} – {dateTime(range.to)}
              </p>
            </div>
            <PermissionGuard permission="contacts.export">
              <Button size="sm" variant="secondary" onClick={exportCsv} disabled={!table}>
                <Download /> CSV
              </Button>
            </PermissionGuard>
          </div>
          {!table ? (
            <LoadingSkeleton rows={5} className="p-4" />
          ) : table.rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">Sem dados para este relatório no período.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                    {table.headers.map((h) => (
                      <th key={h.key} className="px-4 py-2 font-medium">{h.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((r, i) => (
                    <tr key={i} className="border-b border-border/60">
                      {table.headers.map((h) => (
                        <td key={h.key} className="num px-4 py-2">{String(r[h.key] ?? "—")}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="p-4 text-[11px] text-muted-foreground">Métricas de contatos, conversas e oportunidades não são misturadas.</p>
        </Card>
      </div>
    </ScrollPage>
  );
}
