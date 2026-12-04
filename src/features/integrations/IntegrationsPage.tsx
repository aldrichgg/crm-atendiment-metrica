import { Bot, Calendar, Database, FileSpreadsheet, Megaphone, MessageCircle, QrCode, RefreshCw, Server, Target, Workflow } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { useAgents, useConnections, useDepartments, useIntegrations } from "@/hooks/queries";
import { ScrollPage } from "@/components/layout/AppShell";
import { Card, Field, PageHeader, SectionTitle } from "@/components/common/Cards";
import { LoadingSkeleton } from "@/components/common/States";
import { IntegrationStatusBadge } from "@/components/common/StatusBadge";
import { PermissionGuard } from "@/components/common/Guards";
import { Button } from "@/components/ui/button";
import { relative } from "@/lib/format";
import type { Integration } from "@/types/domain";

const ICONS: Record<string, typeof Bot> = { evolution: MessageCircle, n8n: Workflow, supabase: Database, openai: Bot, redis: Server, sheets: FileSpreadsheet, gcal: Calendar, meta_ads: Megaphone, meta_capi: Target };

export function IntegrationCard({ i }: { i: Integration }) {
  const Icon = ICONS[i.key] ?? Server;
  const qc = useQueryClient();
  return (
    <Card className="flex flex-col p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface-elevated">
          <Icon className="h-5 w-5 text-muted-foreground" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[13px] font-semibold">{i.name}</h3>
          <p className="text-xs text-muted-foreground">{i.description}</p>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <IntegrationStatusBadge status={i.status} />
        <span className="ml-auto text-[11px] text-muted-foreground">Verificado {i.last_checked_at ? relative(i.last_checked_at) : "nunca"}</span>
      </div>
      {i.note && <p className="mt-2 text-[11px] text-muted-foreground">{i.note}</p>}
      <PermissionGuard permission="integrations.manage">
        <Button
          size="xs"
          variant="secondary"
          className="mt-3 self-start"
          onClick={() => void qc.invalidateQueries({ queryKey: ["integrations"] }).then(() => toast.success("Status atualizado."))}
        >
          <RefreshCw /> Atualizar status
        </Button>
      </PermissionGuard>
    </Card>
  );
}

export function IntegrationsPage() {
  const q = useIntegrations();
  const conns = useConnections();
  const deps = useDepartments();
  const agents = useAgents();
  return (
    <ScrollPage>
      <PageHeader title="Conexões e integrações" description="Status real das integrações. Nenhuma credencial privada é exibida ou armazenada no navegador." />
      <div className="space-y-6 p-4 md:p-6">
        <section className="space-y-3">
          <SectionTitle>Números de WhatsApp</SectionTitle>
          {conns.data?.map((c) => (
            <Card key={c.id} className="flex flex-wrap items-center gap-4 p-4">
              <span className="flex h-10 w-10 items-center justify-center rounded-md bg-success/10 text-success">
                <MessageCircle className="h-5 w-5" />
              </span>
              <div className="min-w-[160px] flex-1">
                <div className="text-[13px] font-semibold">{c.name}</div>
                <div className="font-mono text-[11px] text-muted-foreground">{c.instance_name}</div>
              </div>
              <Field label="Número">{c.phone_number ?? "Não identificado"}</Field>
              <Field label="Departamento">{deps.data?.find((d) => d.id === c.department_id)?.name ?? "—"}</Field>
              <Field label="Agente">{agents.data?.find((a) => a.id === c.agent_id)?.name ?? "—"}</Field>
              <Field label="Última sincronização">{c.last_checked_at ? relative(c.last_checked_at) : "—"}</Field>
              <IntegrationStatusBadge status={c.status} />
              <PermissionGuard permission="integrations.manage">
                <div className="flex gap-1.5">
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() =>
                      toast.info("Reconexão pelo painel ainda não disponível.", {
                        description: "Para reconectar o número ou gerar um novo QR Code, fale com a equipe Metrica IA.",
                      })
                    }
                  >
                    <QrCode /> Reconectar
                  </Button>
                </div>
              </PermissionGuard>
            </Card>
          ))}
        </section>
        <section className="space-y-3">
          <SectionTitle>Integrações</SectionTitle>
          {q.isLoading ? (
            <LoadingSkeleton variant="cards" rows={6} />
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {q.data?.map((i) => (
                <IntegrationCard key={i.key} i={i} />
              ))}
            </div>
          )}
        </section>
      </div>
    </ScrollPage>
  );
}
