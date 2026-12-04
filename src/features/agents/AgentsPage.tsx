import { Link } from "react-router-dom";
import { ArrowUpRight, Bot, Building2, MessageCircle, Workflow } from "lucide-react";
import { useAgents, useConnections, useDepartments } from "@/hooks/queries";
import { ScrollPage } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/common/Cards";
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/common/States";
import { AgentAvatar } from "@/components/common/UserAvatar";
import { Badge } from "@/components/ui/primitives";
import { int, relative } from "@/lib/format";
import { useSession } from "@/app/session";
import type { Agent } from "@/types/domain";

export const AGENT_STATUS: Record<Agent["status"], { label: string; variant: "success" | "warning" | "danger" | "default" }> = {
  active: { label: "Ativo", variant: "success" },
  paused: { label: "Pausado", variant: "warning" },
  error: { label: "Com falhas", variant: "danger" },
  not_verified: { label: "Não verificado", variant: "default" },
};

export function AgentsPage() {
  const { org, profile } = useSession();
  const internal = !!profile?.is_platform_admin;
  const agents = useAgents();
  const deps = useDepartments();
  const conns = useConnections();

  return (
    <ScrollPage>
      <PageHeader title="Agentes de IA" description="Agentes de atendimento monitorados pela Metrica CRM" />
      <div className="p-4 md:p-6">
        {agents.isError ? (
          <ErrorState error={agents.error} onRetry={() => agents.refetch()} />
        ) : agents.isLoading ? (
          <LoadingSkeleton variant="cards" rows={3} />
        ) : agents.data!.length === 0 ? (
          <EmptyState icon={Bot} title="Nenhum agente nesta organização" description="Os agentes são configurados pela equipe Metrica IA." />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {agents.data!.map((a) => (
              <Link key={a.id} to={`/app/agents/${a.id}`} className="ring-gradient-brand group relative overflow-hidden rounded-lg bg-surface p-5 transition-transform hover:-translate-y-0.5">
                <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-brand-gradient opacity-[0.12] blur-2xl" />
                <div className="flex items-start gap-3">
                  <AgentAvatar size={44} pulse={a.status === "active"} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-[15px] font-semibold">{a.name}</h3>
                      <ArrowUpRight className="h-4 w-4 text-muted-foreground opacity-0 transition group-hover:opacity-100" />
                    </div>
                    <p className="text-xs text-muted-foreground">{a.role_label} · {org?.name}</p>
                  </div>
                  <Badge variant={AGENT_STATUS[a.status].variant}>
                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                    {AGENT_STATUS[a.status].label}
                  </Badge>
                </div>
                <p className="mt-3 line-clamp-2 text-[13px] text-muted-foreground">{a.description}</p>
                <div className="mt-4 grid grid-cols-4 gap-2">
                  {[
                    ["Conversas ativas", a.stats.active_conversations],
                    ["Atendimentos", a.stats.handled_total],
                    ["Qualificados", a.stats.qualified_leads],
                    ["Encaminhados", a.stats.forwarded_to_specialist],
                  ].map(([l, v]) => (
                    <div key={l as string} className="rounded-sm bg-surface-elevated/70 p-2">
                      <div className="num text-lg font-semibold leading-tight">{int(v as number)}</div>
                      <div className="truncate text-[10px] text-muted-foreground">{l}</div>
                    </div>
                  ))}
                </div>
                <div className="mt-4 space-y-1.5 border-t border-border pt-3 text-xs text-muted-foreground">
                  {internal && (
                    <div className="flex items-center gap-2">
                      <Workflow className="h-3.5 w-3.5" />
                      <span className="truncate">{a.n8n_workflow_name}</span>
                      <code className="ml-auto rounded bg-surface-elevated px-1 font-mono text-[10px]">{a.n8n_workflow_id}</code>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <MessageCircle className="h-3.5 w-3.5" />
                    {conns.data?.find((c) => c.id === a.connection_id)?.name ?? "—"}
                    <Building2 className="ml-3 h-3.5 w-3.5" />
                    {deps.data?.find((d) => d.id === a.department_id)?.name ?? "—"}
                    <span className="ml-auto">Última atividade {relative(a.last_activity_at)}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </ScrollPage>
  );
}
