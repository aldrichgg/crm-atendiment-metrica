import { useState } from "react";
import { Check, Copy, MailPlus, MoreHorizontal, Users } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/app/session";
import { ROLE_LABEL } from "@/config/permissions";
import { qk, useAction, useDepartments, useTeam } from "@/hooks/queries";
import { repo, type InviteMemberInput } from "@/services";
import { PageHeader } from "@/components/common/Cards";
import { DataTable, type Column } from "@/components/common/DataTable";
import { EmptyState, ErrorState } from "@/components/common/States";
import { PermissionGuard } from "@/components/common/Guards";
import { AVAILABILITY_LABEL, UserAvatar } from "@/components/common/UserAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge, Label } from "@/components/ui/primitives";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { duration, relative } from "@/lib/format";
import { EditMemberDialog, ToggleAccessDialog, TransferMemberDialog, memberName } from "./MemberDialogs";
import type { TeamMember } from "@/types/domain";

const INVITABLE_ROLES: InviteMemberInput["role"][] = ["org_admin", "manager", "agent", "specialist"];
const NO_DEPARTMENT = "none";

function InviteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { ctx, org } = useSession();
  const deps = useDepartments();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InviteMemberInput["role"]>("agent");
  const [department, setDepartment] = useState(NO_DEPARTMENT);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const close = (v: boolean) => {
    onOpenChange(v);
    if (!v) {
      setFullName("");
      setEmail("");
      setRole("agent");
      setDepartment(NO_DEPARTMENT);
      setLink(null);
      setCopied(false);
    }
  };

  const invite = useAction((input: InviteMemberInput) => repo.inviteMember(ctx, input), {
    invalidate: [qk.team(ctx.orgId)],
    onSuccess: (r) => {
      if (r.status === "invited" && r.invite_link) {
        setLink(r.invite_link);
        return;
      }
      toast.success("Usuário adicionado à organização.", { description: "A conta já existia: ele entra com a senha que já usa." });
      close(false);
    },
  });

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      toast.error("Não foi possível copiar. Selecione o link e copie manualmente.");
    }
  };

  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-md">
        {link ? (
          <>
            <DialogHeader>
              <DialogTitle>Convite criado</DialogTitle>
              <DialogDescription>
                Envie este link para {email.trim()} (WhatsApp ou e-mail). Ao abrir, a pessoa define a senha e passa a acessar {org?.name}. O link vale por 1 hora; depois disso, convide de novo para gerar outro.
              </DialogDescription>
            </DialogHeader>
            <div className="flex gap-2">
              <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Link do convite" />
              <Button variant="secondary" onClick={copy}>
                {copied ? <Check /> : <Copy />} {copied ? "Copiado" : "Copiar"}
              </Button>
            </div>
            <DialogFooter>
              <Button onClick={() => close(false)}>Concluir</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Convidar usuário</DialogTitle>
              <DialogDescription>Gera um link de acesso para {org?.name}. Somente convidados acessam — não há cadastro público.</DialogDescription>
            </DialogHeader>
            <form
              id="invite-form"
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!valid || invite.isPending) return;
                invite.mutate({ email: email.trim(), role, full_name: fullName.trim() || undefined, department_id: department === NO_DEPARTMENT ? null : department });
              }}
            >
              <div className="space-y-1">
                <Label>Nome</Label>
                <Input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Nome da pessoa (opcional)" maxLength={120} />
              </div>
              <div className="space-y-1">
                <Label>E-mail</Label>
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="pessoa@empresa.com" required />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Perfil de acesso</Label>
                  <Select value={role} onValueChange={(v) => setRole(v as InviteMemberInput["role"])}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {INVITABLE_ROLES.map((r) => (
                        <SelectItem key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Departamento</Label>
                  <Select value={department} onValueChange={setDepartment}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_DEPARTMENT}>Nenhum</SelectItem>
                      {deps.data?.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </form>
            <DialogFooter>
              <Button variant="secondary" onClick={() => close(false)}>
                Cancelar
              </Button>
              <Button type="submit" form="invite-form" disabled={!valid || invite.isPending}>
                {invite.isPending ? "Gerando convite…" : "Gerar convite"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function TeamPage() {
  const { org, ctx } = useSession();
  const team = useTeam();
  const deps = useDepartments();
  const [invite, setInvite] = useState(false);
  const [editing, setEditing] = useState<TeamMember | null>(null);
  const [transferring, setTransferring] = useState<TeamMember | null>(null);
  const [toggling, setToggling] = useState<TeamMember | null>(null);
  const depName = (ids: string[]) => ids.map((id) => deps.data?.find((d) => d.id === id)?.name).filter(Boolean).join(", ") || "—";

  const columns: Column<TeamMember>[] = [
    {
      key: "name",
      header: "Nome",
      cell: (m) => (
        <div className="flex items-center gap-2.5">
          <UserAvatar name={memberName(m)} size="sm" availability={m.availability} />
          <div>
            <div className="font-medium">{memberName(m)}</div>
            <div className="text-[11px] text-muted-foreground">{m.profile.email}</div>
          </div>
        </div>
      ),
    },
    { key: "title", header: "Cargo", cell: (m) => m.profile.job_title ?? "—" },
    { key: "role", header: "Perfil", cell: (m) => <Badge variant={m.role === "org_admin" ? "primary" : "default"}>{ROLE_LABEL[m.role]}</Badge> },
    { key: "dept", header: "Departamento", cell: (m) => <span className="text-muted-foreground">{depName(m.department_ids)}</span> },
    { key: "org", header: "Organização", cell: () => org?.name },
    { key: "status", header: "Status", cell: (m) => (m.active ? <Badge variant="success">Ativo</Badge> : <Badge variant="outline">Inativo</Badge>) },
    { key: "avail", header: "Disponibilidade", cell: (m) => AVAILABILITY_LABEL[m.availability] },
    { key: "open", header: "Conversas", cell: (m) => <span className="num">{m.stats.open_conversations}</span> },
    { key: "handled", header: "Atendimentos", cell: (m) => <span className="num">{m.stats.handled_total}</span> },
    { key: "frt", header: "Resp. média", cell: (m) => <span className="num">{duration(m.stats.avg_first_response_sec)}</span> },
    { key: "last", header: "Última atividade", cell: (m) => <span className="whitespace-nowrap text-muted-foreground">{relative(m.last_activity_at)}</span> },
    {
      key: "actions",
      header: "",
      cell: (m) => (
        <PermissionGuard permission="team.manage">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label="Ações">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setEditing(m)}>Editar usuário, perfil e departamentos</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setTransferring(m)}>Transferir conversas</DropdownMenuItem>
              {m.user_id !== ctx.userId && (
                <DropdownMenuItem destructive={m.active} onSelect={() => setToggling(m)}>
                  {m.active ? "Desativar acesso" : "Reativar acesso"}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </PermissionGuard>
      ),
    },
  ];

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Equipe"
        description={`${team.data?.length ?? 0} ${team.data?.length === 1 ? "membro" : "membros"} em ${org?.name}`}
        actions={
          <PermissionGuard permission="team.manage">
            <Button size="sm" onClick={() => setInvite(true)}>
              <MailPlus /> Convidar usuário
            </Button>
          </PermissionGuard>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {team.isError ? <ErrorState error={team.error} onRetry={() => team.refetch()} /> : <DataTable columns={columns} rows={team.data ?? []} loading={team.isLoading} empty={<EmptyState icon={Users} title="Nenhum membro" />} />}
      </div>
      <InviteDialog open={invite} onOpenChange={setInvite} />
      <EditMemberDialog member={editing} onClose={() => setEditing(null)} />
      <TransferMemberDialog member={transferring} onClose={() => setTransferring(null)} />
      <ToggleAccessDialog member={toggling} onClose={() => setToggling(null)} />
    </div>
  );
}
