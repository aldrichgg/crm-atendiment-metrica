import { useSearchParams } from "react-router-dom";
import { Bell, Building2, Clock, Database, FileLock2, KanbanSquare, KeyRound, ListChecks, MessageSquareQuote, Shield, SlidersHorizontal, Tags, User, Users, Bot, Plug } from "lucide-react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { useSession } from "@/app/session";
import { PERMISSIONS, ROLE_LABEL, ROLE_PERMISSIONS } from "@/config/permissions";
import { useDepartments, usePipelines, useQuickReplies, useStages, useTags } from "@/hooks/queries";
import { ScrollPage } from "@/components/layout/AppShell";
import { Card, PageHeader, SectionTitle } from "@/components/common/Cards";
import { NoPermission } from "@/components/common/Guards";
import { TagPill } from "@/components/common/StatusBadge";
import { ThemeSwitcher } from "@/components/layout/ThemeSwitcher";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge, Label, Switch } from "@/components/ui/primitives";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useLocalState } from "@/hooks/use-local-state";
import type { RoleKey } from "@/types/domain";

const SECTIONS = [
  { key: "preferences", label: "Minhas preferências", icon: User, admin: false },
  { key: "company", label: "Dados da empresa", icon: Building2, admin: true },
  { key: "hours", label: "Horários de funcionamento", icon: Clock, admin: true },
  { key: "pipelines", label: "Pipelines", icon: KanbanSquare, admin: true },
  { key: "tags", label: "Etiquetas", icon: Tags, admin: true },
  { key: "fields", label: "Campos personalizados", icon: ListChecks, admin: true },
  { key: "quick", label: "Respostas rápidas", icon: MessageSquareQuote, admin: true },
  { key: "notifications", label: "Notificações", icon: Bell, admin: false },
  { key: "permissions", label: "Permissões", icon: KeyRound, admin: true },
  { key: "security", label: "Segurança", icon: Shield, admin: true },
  { key: "privacy", label: "Privacidade e retenção", icon: FileLock2, admin: true },
] as const;

const DAYS = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];
const NOTIF_EVENTS = ["Nova mensagem", "Novo lead", "Atendimento atribuído", "Atendimento transferido", "Lead qualificado", "Follow-up pendente", "Tarefa vencida", "Mensagem com falha", "Instância desconectada", "Conversão registrada", "Falha de automação"];

function SaveBar() {
  return (
    <div className="flex justify-end">
      <Button size="sm" onClick={() => toast.success("Configurações salvas.")}>
        Salvar alterações
      </Button>
    </div>
  );
}

export function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const { can, org, profile } = useSession();
  const isAdmin = can("settings.manage");
  const tab = params.get("tab") ?? (isAdmin ? "company" : "preferences");
  const tags = useTags();
  const deps = useDepartments();
  const quick = useQuickReplies();
  const pipes = usePipelines();
  const stages = useStages(pipes.data?.find((p) => p.is_default)?.id);
  const [notif, setNotif] = useLocalState<Record<string, { app: boolean; sound: boolean }>>(`metrica.notif.${profile?.id}`, {});
  const visible = SECTIONS.filter((s) => !s.admin || isAdmin);
  const section = visible.find((s) => s.key === tab) ?? visible[0]!;

  return (
    <ScrollPage>
      <PageHeader title="Configurações" description={org?.name} />
      <div className="grid gap-4 p-4 md:p-6 lg:grid-cols-[240px_1fr]">
        <nav className="space-y-0.5">
          {visible.map((s) => (
            <button key={s.key} onClick={() => setParams({ tab: s.key })} className={cn("flex w-full items-center gap-2 rounded-sm px-2.5 py-2 text-left text-[13px] text-muted-foreground hover:bg-surface-elevated hover:text-foreground", section.key === s.key && "bg-selected text-foreground")}>
              <s.icon className="h-4 w-4" /> {s.label}
            </button>
          ))}
          {isAdmin && (
            <div className="space-y-0.5 border-t border-border pt-2">
              <Link to="/app/team" className="flex items-center gap-2 rounded-sm px-2.5 py-2 text-[13px] text-muted-foreground hover:bg-surface-elevated"><Users className="h-4 w-4" /> Equipe</Link>
              <Link to="/app/departments" className="flex items-center gap-2 rounded-sm px-2.5 py-2 text-[13px] text-muted-foreground hover:bg-surface-elevated"><Building2 className="h-4 w-4" /> Departamentos</Link>
              <Link to="/app/agents" className="flex items-center gap-2 rounded-sm px-2.5 py-2 text-[13px] text-muted-foreground hover:bg-surface-elevated"><Bot className="h-4 w-4" /> Agentes</Link>
              <Link to="/app/integrations" className="flex items-center gap-2 rounded-sm px-2.5 py-2 text-[13px] text-muted-foreground hover:bg-surface-elevated"><Plug className="h-4 w-4" /> Integrações</Link>
            </div>
          )}
        </nav>

        <div className="min-w-0 space-y-4">
          {section.admin && !isAdmin ? <NoPermission /> : null}

          {section.key === "preferences" && (
            <Card className="space-y-5 p-5">
              <SectionTitle>Aparência</SectionTitle>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[13px] font-medium">Tema</div>
                  <div className="text-xs text-muted-foreground">Salvo por usuário. O tema escuro é o padrão da plataforma.</div>
                </div>
                <ThemeSwitcher />
              </div>
              <SectionTitle>Disponibilidade</SectionTitle>
              <Select defaultValue="online">
                <SelectTrigger className="w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="online">Online</SelectItem>
                  <SelectItem value="away">Ausente</SelectItem>
                  <SelectItem value="busy">Ocupado</SelectItem>
                  <SelectItem value="offline">Offline (não recebe distribuição)</SelectItem>
                </SelectContent>
              </Select>
            </Card>
          )}

          {section.key === "company" && isAdmin && (
            <Card className="space-y-4 p-5">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1"><Label>Nome da empresa</Label><Input defaultValue={org?.name} /></div>
                <div className="space-y-1"><Label>Identificador</Label><Input defaultValue={org?.slug} disabled /></div>
                <div className="space-y-1"><Label>Fuso horário</Label><Input defaultValue={org?.timezone} /></div>
                <div className="space-y-1"><Label>Plano</Label><Input defaultValue={org?.plan ?? "—"} disabled /></div>
              </div>
              <div className="space-y-1">
                <Label>Logotipo (opcional)</Label>
                <p className="text-xs text-muted-foreground">Exibido apenas no ambiente da organização. A identidade principal da plataforma permanece Metrica IA.</p>
                <Input type="file" accept="image/png,image/svg+xml" className="max-w-sm" />
              </div>
              <SaveBar />
            </Card>
          )}

          {section.key === "hours" && isAdmin && (
            <Card className="space-y-2 p-5">
              {DAYS.map((d, i) => (
                <div key={d} className="flex items-center gap-3">
                  <Switch defaultChecked={i < 6} />
                  <span className="w-24 text-[13px]">{d}</span>
                  <Input type="time" defaultValue="08:00" className="w-28" />
                  <span className="text-xs text-muted-foreground">até</span>
                  <Input type="time" defaultValue={i === 5 ? "12:00" : "18:00"} className="w-28" />
                </div>
              ))}
              <p className="pt-2 text-xs text-muted-foreground">Usado pelas regras de distribuição, pela variável {"{{horario}}"} das respostas rápidas e pelo n8n.</p>
              <SaveBar />
            </Card>
          )}

          {section.key === "pipelines" && isAdmin && (
            <Card className="space-y-3 p-5">
              {pipes.data?.map((p) => (
                <div key={p.id} className="flex items-center gap-2 rounded-sm border border-border p-3">
                  <KanbanSquare className="h-4 w-4 text-muted-foreground" />
                  <span className="text-[13px] font-medium">{p.name}</span>
                  {p.is_default && <Badge variant="primary">Padrão</Badge>}
                  <Button asChild size="xs" variant="ghost" className="ml-auto"><Link to={`/app/crm/${p.id}`}>Abrir</Link></Button>
                </div>
              ))}
              <div className="flex flex-wrap gap-1.5">
                {stages.data?.map((s) => (
                  <span key={s.id} className="flex items-center gap-1.5 rounded-[6px] border border-border px-2 py-0.5 text-xs">
                    <span className="h-2 w-2 rounded-full" style={{ background: s.color }} /> {s.name}
                  </span>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">Etapas são editadas pelo botão "Etapas" no CRM.</p>
            </Card>
          )}

          {section.key === "tags" && isAdmin && (
            <Card className="space-y-3 p-5">
              <div className="flex flex-wrap gap-2">{tags.data?.map((t) => <TagPill key={t.id} tag={t} />)}</div>
              <div className="flex gap-2"><Input placeholder="Nova etiqueta" className="max-w-xs" /><Button size="sm" variant="secondary" onClick={() => toast.info("Disponível com o banco real (crm_tags).")}>Adicionar</Button></div>
            </Card>
          )}

          {section.key === "fields" && isAdmin && (
            <Card className="space-y-2 p-5">
              {["Melhor horário (lista)", "Cidade (texto)"].map((f) => (
                <div key={f} className="flex items-center gap-2 rounded-sm border border-border p-2.5 text-[13px]"><SlidersHorizontal className="h-4 w-4 text-muted-foreground" /> {f}</div>
              ))}
              <p className="text-xs text-muted-foreground">Definições em crm_campos_personalizados; valores em crm_valores_campos.</p>
            </Card>
          )}

          {section.key === "quick" && isAdmin && (
            <Card className="divide-y divide-border">
              {quick.data?.map((q) => (
                <div key={q.id} className="flex items-start gap-3 p-3">
                  <code className="rounded-[5px] bg-surface-elevated px-1.5 py-0.5 font-mono text-[11px] text-primary dark:text-[#b48af7]">/{q.shortcut}</code>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium">{q.title} <span className="text-xs font-normal text-muted-foreground">· {q.category}</span></div>
                    <div className="text-xs text-muted-foreground">{q.content}</div>
                  </div>
                  <Badge>{q.visibility === "organization" ? "Organização" : q.visibility === "department" ? deps.data?.find((d) => d.id === q.department_id)?.name : "Privada"}</Badge>
                </div>
              ))}
              <p className="p-3 text-xs text-muted-foreground">Variáveis: {"{{cliente}} {{atendente}} {{empresa}} {{horario}}"}. Use "/" no compositor para inserir.</p>
            </Card>
          )}

          {section.key === "notifications" && (
            <Card className="p-5">
              <div className="mb-2 grid grid-cols-[1fr_80px_80px] text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                <span>Evento</span><span className="text-center">No app</span><span className="text-center">Som</span>
              </div>
              {NOTIF_EVENTS.map((e) => {
                const v = notif[e] ?? { app: true, sound: false };
                return (
                  <div key={e} className="grid grid-cols-[1fr_80px_80px] items-center border-t border-border/60 py-2 text-[13px]">
                    <span>{e}</span>
                    <span className="flex justify-center"><Switch checked={v.app} onCheckedChange={(x) => setNotif({ ...notif, [e]: { ...v, app: x } })} /></span>
                    <span className="flex justify-center"><Switch checked={v.sound} onCheckedChange={(x) => setNotif({ ...notif, [e]: { ...v, sound: x } })} /></span>
                  </div>
                );
              })}
              <p className="pt-2 text-xs text-muted-foreground">Preferências individuais. Sons são desativados por padrão.</p>
            </Card>
          )}

          {section.key === "permissions" && isAdmin && (
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-xs">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th className="px-3 py-2 font-medium text-muted-foreground">Permissão</th>
                    {(["org_admin", "manager", "agent", "specialist"] as RoleKey[]).map((r) => (
                      <th key={r} className="px-3 py-2 text-center font-medium text-muted-foreground">{ROLE_LABEL[r]}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {PERMISSIONS.filter((p) => p !== "platform.admin").map((p) => (
                    <tr key={p} className="border-b border-border/60">
                      <td className="px-3 py-1.5 font-mono">{p}</td>
                      {(["org_admin", "manager", "agent", "specialist"] as RoleKey[]).map((r) => (
                        <td key={r} className="px-3 py-1.5 text-center">{ROLE_PERMISSIONS[r].includes(p) ? <span className="text-success">●</span> : <span className="text-muted-foreground/40">○</span>}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="p-3 text-xs text-muted-foreground">Fonte da verdade: tabelas roles / permissions / role_permissions, aplicadas por RLS e pela Edge Function. Ocultar menus é apenas conveniência visual.</p>
            </Card>
          )}

          {section.key === "security" && isAdmin && (
            <Card className="space-y-3 p-5 text-[13px]">
              {[
                ["Cadastro público desabilitado", "Acesso apenas por convite.", true],
                ["Sessão expira após inatividade", "8 horas sem atividade.", true],
                ["Exportações exigem permissão e são auditadas", "contacts.export", true],
                ["Mídias privadas com URL temporária", "Supabase Storage com URLs assinadas (60 s).", true],
                ["Autenticação em dois fatores", "Disponível via Supabase Auth MFA — a configurar.", false],
              ].map(([t, d, on]) => (
                <div key={t as string} className="flex items-center justify-between gap-3 rounded-sm border border-border p-3">
                  <div><div className="font-medium">{t}</div><div className="text-xs text-muted-foreground">{d}</div></div>
                  <Switch checked={on as boolean} disabled />
                </div>
              ))}
            </Card>
          )}

          {section.key === "privacy" && isAdmin && (
            <Card className="space-y-4 p-5 text-[13px]">
              <div className="flex items-center gap-3">
                <Database className="h-4 w-4 text-muted-foreground" />
                <span className="flex-1">Retenção de mensagens</span>
                <Select defaultValue="24">
                  <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="12">12 meses</SelectItem>
                    <SelectItem value="24">24 meses</SelectItem>
                    <SelectItem value="60">60 meses</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="rounded-sm border border-border p-3 text-xs text-muted-foreground">
                LGPD: exportação autorizada de dados do titular, solicitação de exclusão (anonimização com trilha de auditoria), minimização de dados e controle de acesso. Caso a organização trate dados sensíveis ou de saúde, ative controles adicionais de acesso e retenção reduzida.
              </div>
              <SaveBar />
            </Card>
          )}
        </div>
      </div>
    </ScrollPage>
  );
}
