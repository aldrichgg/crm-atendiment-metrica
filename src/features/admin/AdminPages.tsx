/**
 * Painel superadministrador Metrica IA — separado dos ambientes dos clientes.
 * Acesso apenas para profiles.is_platform_admin (validado também no backend).
 */
import { NavLink, Outlet, Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Building2, CreditCard, LayoutDashboard, LogOut, Menu, Plug, Settings, Shield, Users, MessageSquare, Bot, Wifi, X } from "lucide-react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useState } from "react";
import { useSession } from "@/app/session";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { Card, Field, MetricCard, PageHeader } from "@/components/common/Cards";
import { DataTable } from "@/components/common/DataTable";
import { OrgMark } from "@/components/layout/OrganizationSwitcher";
import { IntegrationStatusBadge, WarningInline } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
import { repo } from "@/services";
import { ROLE_LABEL } from "@/config/permissions";
import { dateShort, int } from "@/lib/format";
import { cn } from "@/lib/utils";
import { InviteAdminDialog, NewOrganizationDialog, OrgStatusDialog, PLAN_LABEL } from "./AdminDialogs";

/** Visão agregada da plataforma. Dados restritos a platform admins via RLS. */
function usePlatform() {
  return useQuery({ queryKey: ["platform"], queryFn: () => repo.getPlatformOverview() });
}

const NAV = [
  { to: "/admin/dashboard", label: "Dashboard global", icon: LayoutDashboard },
  { to: "/admin/organizations", label: "Organizações", icon: Building2 },
  { to: "/admin/users", label: "Usuários", icon: Users },
  { to: "/admin/plans", label: "Planos", icon: CreditCard },
  { to: "/admin/integrations", label: "Integrações", icon: Plug },
  { to: "/admin/settings", label: "Configurações globais", icon: Settings },
];

function AdminNav({ onNavigate }: { onNavigate?: () => void }) {
  const { signOut } = useSession();
  const navigate = useNavigate();
  return (
    <>
      <div className="mx-3 mb-2 flex items-center gap-2 rounded-sm border border-primary/30 bg-primary/10 px-2.5 py-1.5 text-xs font-medium text-primary dark:text-[#b48af7]">
        <Shield className="h-3.5 w-3.5" /> Administração da plataforma
      </div>
      <nav className="flex-1 space-y-px px-2">
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            onClick={onNavigate}
            className={({ isActive }) => cn("flex h-9 items-center gap-2.5 rounded-sm px-2 text-[13px] font-medium text-muted-foreground hover:bg-surface-elevated hover:text-foreground md:h-8", isActive && "bg-selected text-foreground")}
          >
            <n.icon className="h-4 w-4" /> {n.label}
          </NavLink>
        ))}
      </nav>
      <div className="space-y-1 border-t border-border p-2">
        <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => navigate("/select-organization")}>
          <ArrowLeft /> Ambientes de clientes
        </Button>
        <Button variant="ghost" size="sm" className="w-full justify-start text-danger" onClick={() => void signOut().then(() => navigate("/login"))}>
          <LogOut /> Sair
        </Button>
      </div>
    </>
  );
}

export function AdminLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="flex h-full flex-col md:flex-row">
      {/* Celular: barra superior com menu */}
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-sidebar px-2 md:hidden">
        <Button variant="ghost" size="icon" aria-label="Abrir menu" onClick={() => setMenuOpen(true)}>
          <Menu className="h-5 w-5" />
        </Button>
        <BrandLogo size={22} showProduct={false} />
      </header>
      <DialogPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 md:hidden" />
          <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 flex w-[272px] max-w-[85vw] flex-col bg-sidebar shadow-pop md:hidden" aria-describedby={undefined}>
            <DialogPrimitive.Title className="sr-only">Menu da administração</DialogPrimitive.Title>
            <div className="flex h-12 items-center justify-between px-3">
              <BrandLogo size={22} showProduct={false} />
              <Button variant="ghost" size="icon" aria-label="Fechar menu" onClick={() => setMenuOpen(false)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <AdminNav onNavigate={() => setMenuOpen(false)} />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
      <aside className="hidden w-[248px] shrink-0 flex-col border-r border-border bg-sidebar md:flex">
        <div className="flex h-14 items-center px-3">
          <BrandLogo size={26} showProduct={false} />
        </div>
        <AdminNav />
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  );
}

export function AdminDashboard() {
  const q = usePlatform();
  const o = q.data?.orgs ?? [];
  return (
    <>
      <PageHeader title="Dashboard global" description={<span className="flex items-center gap-2">Metrica IA · visão da plataforma</span>} />
      <div className="space-y-4 p-4 md:p-6">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <MetricCard label="Organizações" value={int(o.length)} icon={Building2} tone="primary" />
          <MetricCard label="Ativas" value={int(o.filter((x) => x.status === "active").length)} tone="success" />
          <MetricCard label="Suspensas" value={int(o.filter((x) => x.status === "suspended").length)} />
          <MetricCard label="Usuários" value={int(q.data?.users.length ?? 0)} icon={Users} />
          <MetricCard label="Agentes" value={int(o.reduce((a, x) => a + x.agents, 0))} icon={Bot} tone="primary" />
          <MetricCard label="Conexões WhatsApp" value={int(o.reduce((a, x) => a + x.connections.length, 0))} icon={Wifi} />
          <MetricCard label="Mensagens registradas" value={int(o.reduce((a, x) => a + x.messages, 0))} icon={MessageSquare} />
          <MetricCard label="Atendimentos" value={int(o.reduce((a, x) => a + x.conversations, 0))} />
          <MetricCard label="Consumo de recursos" value="—" hint="Não mensurado ainda" />
        </div>
        <WarningInline>O acesso operacional aos dados de clientes é excepcional, exige justificativa e é registrado em crm_auditoria.</WarningInline>
      </div>
    </>
  );
}

export function AdminOrganizations() {
  const q = usePlatform();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader title="Organizações" actions={<Button size="sm" onClick={() => setCreating(true)}>Nova organização</Button>} />
      <NewOrganizationDialog open={creating} onClose={() => setCreating(false)} />
      <DataTable
        rows={q.data?.orgs ?? []}
        onRowClick={(o) => navigate(`/admin/organizations/${o.id}`)}
        columns={[
          { key: "name", header: "Organização", cell: (o) => <span className="flex items-center gap-2.5"><OrgMark name={o.name} size={24} /><span className="font-medium">{o.name}</span></span> },
          { key: "plan", header: "Plano", cell: (o) => <Badge>{(o.plan && PLAN_LABEL[o.plan]) ?? o.plan ?? "—"}</Badge> },
          { key: "status", header: "Status", cell: (o) => <Badge variant={o.status === "active" ? "success" : "danger"}>{o.status === "active" ? "Ativa" : "Suspensa"}</Badge> },
          { key: "users", header: "Usuários", cell: (o) => <span className="num">{o.users}</span> },
          { key: "agents", header: "Agentes", cell: (o) => <span className="num">{o.agents}</span> },
          { key: "conns", header: "Conexões", cell: (o) => <span className="num">{o.connections.length}</span> },
          { key: "created", header: "Criada em", cell: (o) => dateShort(o.created_at) },
        ]}
      />
    </>
  );
}

export function AdminOrganization() {
  const { organizationId } = useParams();
  const q = usePlatform();
  const o = q.data?.orgs.find((x) => x.id === organizationId);
  const [inviting, setInviting] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  if (!o)
    return (
      <>
        <PageHeader title={q.isLoading ? "Carregando…" : "Organização não encontrada"} description={<Link to="/admin/organizations" className="text-xs hover:underline">← Organizações</Link>} />
        {q.isError && <div className="p-6 text-[13px] text-danger">Não foi possível carregar os dados. Tente novamente.</div>}
      </>
    );
  return (
    <>
      <PageHeader
        title={o.name}
        description={<Link to="/admin/organizations" className="text-xs hover:underline">← Organizações</Link>}
        actions={
          <>
            <Button size="sm" variant="secondary" onClick={() => setInviting(true)}>Convidar administrador</Button>
            <Button size="sm" variant={o.status === "active" ? "danger" : "default"} onClick={() => setStatusOpen(true)}>{o.status === "active" ? "Suspender acesso" : "Reativar"}</Button>
          </>
        }
      />
      <InviteAdminDialog org={inviting ? o : null} onClose={() => setInviting(false)} />
      <OrgStatusDialog org={statusOpen ? o : null} onClose={() => setStatusOpen(false)} />
      <div className="grid gap-4 p-4 md:grid-cols-2 md:p-6">
        <Card className="grid grid-cols-2 gap-4 p-4">
          <Field label="Identificador">{o.slug}</Field>
          <Field label="Plano">{(o.plan && PLAN_LABEL[o.plan]) ?? o.plan ?? "—"}</Field>
          <Field label="Status">{o.status === "active" ? "Ativa" : "Suspensa"}</Field>
          <Field label="Fuso">{o.timezone}</Field>
          <Field label="Criada em">{dateShort(o.created_at)}</Field>
        </Card>
        <Card className="space-y-2 p-4">
          <h3 className="text-[13px] font-semibold">Conexões vinculadas</h3>
          {!o.connections.length && <p className="text-xs text-muted-foreground">Nenhuma conexão vinculada.</p>}
          {o.connections.map((c) => (
            <div key={c.id} className="flex items-center gap-2 rounded-sm border border-border p-2.5 text-[13px]">
              {c.name} <span className="font-mono text-[11px] text-muted-foreground">{c.instance_name}</span>
              <span className="ml-auto"><IntegrationStatusBadge status={c.status} /></span>
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}

export function AdminUsers() {
  const q = usePlatform();
  return (
    <>
      <PageHeader title="Usuários da plataforma" />
      <DataTable
        rows={q.data?.users ?? []}
        columns={[
          { key: "name", header: "Nome", cell: (u) => <span className="font-medium">{u.profile.full_name}</span> },
          { key: "email", header: "E-mail", cell: (u) => u.profile.email },
          { key: "org", header: "Organização", cell: (u) => u.org },
          { key: "role", header: "Perfil", cell: (u) => ROLE_LABEL[u.role] },
          { key: "status", header: "Status", cell: (u) => <Badge variant={u.active ? "success" : "outline"}>{u.active ? "Ativo" : "Inativo"}</Badge> },
        ]}
      />
    </>
  );
}

export function AdminPlans() {
  const plans = [
    { name: "Starter", users: 3, agents: 1, conns: 1, msgs: "5 mil/mês" },
    { name: "Professional", users: 15, agents: 3, conns: 3, msgs: "50 mil/mês" },
    { name: "Enterprise", users: "Sob consulta", agents: "Sob consulta", conns: "Sob consulta", msgs: "Sob consulta" },
  ];
  return (
    <>
      <PageHeader title="Planos" description="Estrutura preparada para planos comerciais" />
      <div className="space-y-4 p-4 md:p-6">
        <WarningInline>Nenhum provedor de pagamentos está configurado. Não há cobrança real nem pagamentos simulados. Valores mensais ainda não definidos.</WarningInline>
        <div className="grid gap-4 md:grid-cols-3">
          {plans.map((p) => (
            <Card key={p.name} className="space-y-2 p-5">
              <h3 className="text-base font-semibold">{p.name}</h3>
              {[["Usuários", p.users], ["Agentes", p.agents], ["Conexões", p.conns], ["Mensagens", p.msgs], ["Valor mensal", "—"]].map(([l, v]) => (
                <div key={l as string} className="flex justify-between text-[13px]"><span className="text-muted-foreground">{l}</span><span className="num">{v}</span></div>
              ))}
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}

export function AdminIntegrations() {
  const q = usePlatform();
  return (
    <>
      <PageHeader title="Monitoramento de integrações" />
      <div className="space-y-2 p-4 md:p-6">
        {q.data?.orgs.flatMap((o) => o.connections.map((c) => (
          <Card key={c.id} className="flex items-center gap-3 p-3 text-[13px]">
            <OrgMark name={o.name} size={24} /> <span className="font-medium">{o.name}</span> · {c.name}
            <span className="font-mono text-[11px] text-muted-foreground">{c.instance_name}</span>
            <span className="ml-auto"><IntegrationStatusBadge status={c.status} /></span>
          </Card>
        )))}
      </div>
    </>
  );
}

export function AdminSettings() {
  return (
    <>
      <PageHeader title="Configurações globais" />
      <div className="p-4 md:p-6">
        <Card className="space-y-3 p-5 text-[13px]">
          <p>Configurações globais (limites padrão, recursos habilitados por plano, políticas de retenção padrão) ficam em tabelas restritas a administradores da plataforma.</p>
          <p className="text-muted-foreground">Chaves e segredos das integrações ficam apenas no servidor — nunca nesta interface.</p>
        </Card>
      </div>
    </>
  );
}
