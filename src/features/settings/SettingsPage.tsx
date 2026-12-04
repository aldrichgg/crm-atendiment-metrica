import { useSearchParams } from "react-router-dom";
import { Bell, Building2, Clock, FileLock2, KanbanSquare, KeyRound, ListChecks, MessageSquareQuote, Shield, Tags, User, Users, Bot, Plug } from "lucide-react";
import { Link } from "react-router-dom";
import { useSession } from "@/app/session";
import { PERMISSIONS, ROLE_LABEL, ROLE_PERMISSIONS } from "@/config/permissions";
import { useDepartments, usePipelines, useStages } from "@/hooks/queries";
import { ScrollPage } from "@/components/layout/AppShell";
import { Card, PageHeader, SectionTitle } from "@/components/common/Cards";
import { NoPermission } from "@/components/common/Guards";
import { ThemeSwitcher } from "@/components/layout/ThemeSwitcher";
import { Button } from "@/components/ui/button";
import { Badge, Switch } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { useLocalState } from "@/hooks/use-local-state";
import type { RoleKey } from "@/types/domain";
import { AvailabilitySetting, CompanySettings, FieldsSettings, HoursSettings, PrivacySettings, QuickRepliesSettings, TagsSettings } from "./SettingsSections";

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

const NOTIF_EVENTS = ["Nova mensagem", "Novo lead", "Atendimento atribuído", "Atendimento transferido", "Lead qualificado", "Follow-up pendente", "Tarefa vencida", "Mensagem com falha", "Instância desconectada", "Conversão registrada", "Falha de automação"];


export function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const { can, org, profile } = useSession();
  const isAdmin = can("settings.manage");
  const tab = params.get("tab") ?? (isAdmin ? "company" : "preferences");
  const deps = useDepartments();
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
              <AvailabilitySetting />
            </Card>
          )}

          {section.key === "company" && isAdmin && <CompanySettings />}

          {section.key === "hours" && isAdmin && <HoursSettings />}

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

          {section.key === "tags" && isAdmin && <TagsSettings />}

          {section.key === "fields" && isAdmin && <FieldsSettings />}

          {section.key === "quick" && isAdmin && <QuickRepliesSettings departmentName={(id) => deps.data?.find((d) => d.id === id)?.name} />}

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
              <p className="p-3 text-xs text-muted-foreground">As permissões são verificadas no servidor a cada ação. Ocultar menus é apenas conveniência visual.</p>
            </Card>
          )}

          {section.key === "security" && isAdmin && (
            <Card className="space-y-3 p-5 text-[13px]">
              {[
                ["Cadastro público desabilitado", "Acesso somente por convite de um administrador.", "Ativo"],
                ["Permissões verificadas no servidor", "Cada ação é validada pelo perfil de acesso do usuário, não apenas escondida na tela.", "Ativo"],
                ["Mídias privadas com link temporário", "Arquivos ficam em armazenamento privado e são abertos por links que expiram.", "Ativo"],
                ["Autenticação em dois fatores", "Ainda não disponível.", "Em breve"],
              ].map(([t, d, st]) => (
                <div key={t} className="flex items-center justify-between gap-3 rounded-sm border border-border p-3">
                  <div>
                    <div className="font-medium">{t}</div>
                    <div className="text-xs text-muted-foreground">{d}</div>
                  </div>
                  <Badge variant={st === "Ativo" ? "success" : "outline"}>{st}</Badge>
                </div>
              ))}
            </Card>
          )}

          {section.key === "privacy" && isAdmin && <PrivacySettings />}
        </div>
      </div>
    </ScrollPage>
  );
}
