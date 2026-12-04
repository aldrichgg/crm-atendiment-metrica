import { useSession } from "@/app/session";
import { ArrowRight, Workflow, Zap, PlayCircle } from "lucide-react";
import { useAutomations } from "@/hooks/queries";
import { ScrollPage } from "@/components/layout/AppShell";
import { Card, PageHeader } from "@/components/common/Cards";
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/common/States";
import { Badge } from "@/components/ui/primitives";
import { int, relative } from "@/lib/format";
import { cn } from "@/lib/utils";

export const TRIGGERS = ["Novo lead", "Nova mensagem", "Mudança de etapa", "Lead qualificado", "Lead encaminhado", "Atendimento finalizado", "Conversão registrada", "Follow-up pendente", "Tarefa vencida", "Atendimento sem resposta", "Mudança de responsável"];
export const ACTIONS = ["Enviar mensagem", "Criar tarefa", "Adicionar etiqueta", "Alterar etapa", "Atribuir atendente", "Encaminhar ao especialista", "Ativar ou desativar IA", "Agendar follow-up", "Registrar conversão", "Executar automação autorizada"];

const STATUS = { active: ["Ativa", "success"], paused: ["Pausada", "warning"], draft: ["Contrato documentado", "outline"] } as const;

export function AutomationsPage() {
  const q = useAutomations();
  const internal = !!useSession().profile?.is_platform_admin;
  return (
    <ScrollPage>
      <PageHeader title="Automações" description="Regras comerciais executadas automaticamente no servidor e monitoradas pela Metrica CRM." />
      <div className="space-y-6 p-4 md:p-6">
        {q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : q.data!.length === 0 ? (
          <EmptyState icon={Workflow} title="Nenhuma automação" />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {q.data!.map((a) => {
              const [label, variant] = STATUS[a.status];
              const failRate = a.runs_total ? a.failures_total / a.runs_total : 0;
              return (
                <Card key={a.id} className="p-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-primary/10 text-primary dark:text-[#b48af7]">
                      <Workflow className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-[13px] font-semibold">{a.name}</h3>
                        <Badge variant={variant} className="ml-auto">{label}</Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">{a.description}</p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center gap-2 text-xs">
                    <Badge variant="accent"><Zap /> {a.trigger}</Badge>
                    <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                    <Badge variant="primary"><PlayCircle /> {a.action}</Badge>
                  </div>
                  <div className="mt-3 grid grid-cols-4 gap-2 border-t border-border pt-3 text-xs">
                    <div>
                      <div className="text-muted-foreground">Execuções</div>
                      <div className="num font-semibold">{int(a.runs_total)}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">Falhas</div>
                      <div className={cn("num font-semibold", failRate > 0.02 && "text-danger")}>{int(a.failures_total)}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">Última execução</div>
                      <div>{relative(a.last_run_at)}</div>
                    </div>
                    {internal && (
                      <div className="min-w-0">
                        <div className="text-muted-foreground">Workflow</div>
                        <div className="truncate font-mono text-[11px]" title={a.n8n_workflow_name ?? ""}>{a.n8n_workflow_id ?? "a implementar"}</div>
                      </div>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-4">
            <h3 className="mb-2 text-[13px] font-semibold">Gatilhos suportados pelo contrato</h3>
            <div className="flex flex-wrap gap-1.5">{TRIGGERS.map((t) => <Badge key={t}>{t}</Badge>)}</div>
          </Card>
          <Card className="p-4">
            <h3 className="mb-2 text-[13px] font-semibold">Ações suportadas pelo contrato</h3>
            <div className="flex flex-wrap gap-1.5">{ACTIONS.map((t) => <Badge key={t}>{t}</Badge>)}</div>
          </Card>
        </div>
        <p className="text-[11px] text-muted-foreground">Novas automações são publicadas pela equipe Metrica IA após teste e autorização.</p>
      </div>
    </ScrollPage>
  );
}
