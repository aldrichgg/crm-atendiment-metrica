import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from "recharts";
import { DollarSign, Link2, Megaphone, Target, Users } from "lucide-react";
import { rangeFromPreset, type DateRange } from "@/services/analytics";
import { ScrollPage } from "@/components/layout/AppShell";
import { Card, ChartCard, MetricCard, PageHeader } from "@/components/common/Cards";
import { EmptyState, LoadingSkeleton } from "@/components/common/States";
import { WarningInline } from "@/components/common/StatusBadge";
import { Badge } from "@/components/ui/primitives";
import { ChartTooltip, Legend, SERIES, axisProps, gridProps, hoverCursor } from "@/components/charts/ChartKit";
import { int, pct } from "@/lib/format";
import { PeriodFilter, useDashboard } from "@/features/dashboard/DashboardPage";

export function MarketingPage() {
  const [range, setRange] = useState<DateRange>(() => rangeFromPreset("30d"));
  const q = useDashboard(range, {});
  const d = q.data;
  const totalLeads = d?.kpis.new_leads ?? 0;
  const qualified = d?.kpis.qualified_leads ?? 0;

  return (
    <ScrollPage>
      <PageHeader title="Origem dos leads" description={<span className="flex items-center gap-2">Inteligência de aquisição</span>}>
        <PeriodFilter range={range} onChange={setRange} />
      </PageHeader>
      <div className="space-y-4 p-4 md:p-6">
        {!d ? (
          <LoadingSkeleton variant="cards" rows={4} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <MetricCard label="Leads no período" value={int(totalLeads)} icon={Users} tone="primary" />
              <MetricCard label="Taxa de qualificação" value={totalLeads ? pct(qualified / totalLeads) : "—"} icon={Target} definition="Leads qualificados ÷ novos leads do período." />
              <MetricCard label="Taxa de conversão" value={d.kpis.conversion_rate === null ? "—" : pct(d.kpis.conversion_rate)} icon={Target} tone="success" />
              <MetricCard label="Custo por lead" value="—" hint="Sem dados reais de investimento" icon={DollarSign} />
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              <ChartCard title="Performance comercial por origem" actions={<Legend items={[{ label: "Leads", color: SERIES[0] }, { label: "Conversões", color: SERIES[1] }]} />}>
                {d.sources.length ? (
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={d.sources} margin={{ top: 10, right: 12, left: -16, bottom: 0 }} barGap={2}>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="source" {...axisProps} />
                      <YAxis {...axisProps} allowDecimals={false} />
                      <RTooltip content={<ChartTooltip />} cursor={hoverCursor} />
                      <Bar dataKey="leads" name="Leads" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                      <Bar dataKey="conversions" name="Conversões" fill="var(--chart-2)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyState compact title="Sem leads no período" />
                )}
              </ChartCard>
              <Card>
                <div className="px-4 pt-3.5">
                  <h3 className="text-[13px] font-semibold">Leads por campanha</h3>
                  <p className="text-xs text-muted-foreground">Agrupado por utm_campaign</p>
                </div>
                {d.campaigns.length ? (
                  <table className="m-2 w-[calc(100%-1rem)] text-[13px]">
                    <thead>
                      <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                        <th className="px-2 py-2 font-medium">Campanha</th>
                        <th className="px-2 py-2 text-right font-medium">Leads</th>
                        <th className="px-2 py-2 text-right font-medium">Qualificação</th>
                        <th className="px-2 py-2 text-right font-medium">Conversões</th>
                        <th className="px-2 py-2 text-right font-medium">Custo/conv.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.campaigns.map((c) => (
                        <tr key={c.campaign} className="border-t border-border/60">
                          <td className="px-2 py-2 font-mono text-xs">{c.campaign}</td>
                          <td className="num px-2 py-2 text-right">{c.leads}</td>
                          <td className="num px-2 py-2 text-right">{pct(c.qualified / c.leads, 0)}</td>
                          <td className="num px-2 py-2 text-right">{c.conversions}</td>
                          <td className="px-2 py-2 text-right text-xs text-muted-foreground">—</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <EmptyState compact icon={Megaphone} title="Nenhum lead com campanha" />
                )}
              </Card>
            </div>
            <WarningInline>
              Custos por lead e por conversão só serão exibidos quando houver dados reais de investimento (integração Meta Ads). A Metrica CRM não estima gastos nem atribuições.
            </WarningInline>
            <Card className="space-y-2 p-4">
              <h3 className="flex items-center gap-2 text-[13px] font-semibold"><Link2 className="h-4 w-4" /> Rastreamento armazenado por lead</h3>
              <div className="flex flex-wrap gap-1.5">
                {["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "campaign_id", "adset_id", "ad_id", "referência do anúncio", "página de origem", "click IDs (quando permitido)", "data de aquisição", "primeira interação", "última interação"].map((f) => (
                  <Badge key={f}>{f}</Badge>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                O workflow "Sao Matheus - Sheets para Meta Lead CAPI" (G2f4uk4ALhYG1vc2) é preservado. Eventos de conversão para a Meta usam event_id idempotente para não duplicar envios.
              </p>
            </Card>
          </>
        )}
      </div>
    </ScrollPage>
  );
}
