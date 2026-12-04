import { useQuery } from "@tanstack/react-query";
import { Bot, Building2, Clock, Hourglass, Shuffle } from "lucide-react";
import { useSession } from "@/app/session";
import { repo } from "@/services";
import { useAgents, useDepartments, useTeam } from "@/hooks/queries";
import { ScrollPage } from "@/components/layout/AppShell";
import { Card, PageHeader } from "@/components/common/Cards";
import { EmptyState, LoadingSkeleton } from "@/components/common/States";
import { UserAvatar } from "@/components/common/UserAvatar";
import { Badge } from "@/components/ui/primitives";
import { since } from "@/lib/format";
import type { Department } from "@/types/domain";

export const DISTRIBUTION_LABEL: Record<Department["distribution"], string> = {
  manual: "Manual",
  round_robin: "Round robin",
  available: "Atendente disponível",
  least_busy: "Menor quantidade de conversas",
  n8n_rule: "Regra personalizada",
};

export function DepartmentsPage() {
  const { ctx } = useSession();
  const deps = useDepartments();
  const team = useTeam();
  const agents = useAgents();
  const queue = useQuery({ queryKey: ["conversations", ctx.orgId, { tab: "unassigned" }], queryFn: () => repo.listConversations(ctx, { tab: "unassigned", sort: "waiting" }) });

  return (
    <ScrollPage>
      <PageHeader title="Departamentos" description="Equipes, filas e regras de distribuição. A distribuição é automática e evita atribuições duplicadas." />
      <div className="p-4 md:p-6">
        {deps.isLoading ? (
          <LoadingSkeleton variant="cards" rows={4} />
        ) : !deps.data?.length ? (
          <EmptyState icon={Building2} title="Nenhum departamento" />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {deps.data.map((d) => {
              const q = (queue.data?.items ?? []).filter((c) => c.department_id === d.id);
              const oldest = q[0];
              const members = (team.data ?? []).filter((m) => d.member_ids.includes(m.id));
              return (
                <Card key={d.id} className="p-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-sm" style={{ background: `${d.color}22`, color: d.color }}>
                      <Building2 className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-[14px] font-semibold">{d.name}</h3>
                      <p className="text-xs text-muted-foreground">{d.description}</p>
                    </div>
                    <Badge>
                      <Shuffle /> {DISTRIBUTION_LABEL[d.distribution]}
                    </Badge>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-sm bg-surface-elevated/70 p-2">
                      <div className="flex items-center gap-1 text-muted-foreground"><Hourglass className="h-3 w-3" /> Na fila</div>
                      <div className="num text-lg font-semibold">{q.length}</div>
                    </div>
                    <div className="rounded-sm bg-surface-elevated/70 p-2">
                      <div className="flex items-center gap-1 text-muted-foreground"><Clock className="h-3 w-3" /> Maior espera</div>
                      <div className="num text-lg font-semibold">{oldest ? since(oldest.last_inbound_at ?? oldest.last_message_at) : "—"}</div>
                    </div>
                    <div className="rounded-sm bg-surface-elevated/70 p-2">
                      <div className="text-muted-foreground">Horário</div>
                      <div className="font-medium">Seg–Sex 8h–18h</div>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <div className="flex -space-x-1.5">
                      {members.map((m) => (
                        <UserAvatar key={m.id} name={m.profile.full_name} size="sm" availability={m.availability} className="ring-2 ring-surface rounded-full" />
                      ))}
                    </div>
                    <span className="text-xs text-muted-foreground">{members.length} {members.length === 1 ? "membro" : "membros"}</span>
                    {d.agent_ids.map((id) => (
                      <Badge key={id} variant="primary" className="ml-auto">
                        <Bot /> {agents.data?.find((a) => a.id === id)?.name ?? "Agente"}
                      </Badge>
                    ))}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </ScrollPage>
  );
}
