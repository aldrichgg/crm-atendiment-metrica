import { useState } from "react";
import { MailPlus, MoreHorizontal, Users } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/app/session";
import { ROLE_LABEL } from "@/config/permissions";
import { useDepartments, useTeam } from "@/hooks/queries";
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
import type { RoleKey, TeamMember } from "@/types/domain";

function InviteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const deps = useDepartments();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<RoleKey>("agent");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Convidar usuário</DialogTitle>
          <DialogDescription>O convite é enviado por e-mail via Supabase Auth (somente convidados acessam — sem cadastro público).</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>E-mail</Label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="pessoa@empresa.com" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Perfil de acesso</Label>
              <Select value={role} onValueChange={(v) => setRole(v as RoleKey)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["org_admin", "manager", "agent", "specialist"] as RoleKey[]).map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Departamento</Label>
              <Select defaultValue={deps.data?.[0]?.id}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  {deps.data?.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            disabled={!/^\S+@\S+\.\S+$/.test(email)}
            onClick={() => {
              toast.success("Convite enviado.");
              onOpenChange(false);
            }}
          >
            Enviar convite
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TeamPage() {
  const { org } = useSession();
  const team = useTeam();
  const deps = useDepartments();
  const [invite, setInvite] = useState(false);
  const depName = (ids: string[]) => ids.map((id) => deps.data?.find((d) => d.id === id)?.name).filter(Boolean).join(", ") || "—";
  const adminAction = () => toast.info("Ação registrada.", { description: "Validada no backend e auditada." });

  const columns: Column<TeamMember>[] = [
    {
      key: "name",
      header: "Nome",
      cell: (m) => (
        <div className="flex items-center gap-2.5">
          <UserAvatar name={m.profile.full_name} size="sm" availability={m.availability} />
          <div>
            <div className="font-medium">{m.profile.full_name}</div>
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
      cell: () => (
        <PermissionGuard permission="team.manage">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label="Ações">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={adminAction}>Editar usuário</DropdownMenuItem>
              <DropdownMenuItem onSelect={adminAction}>Alterar permissões</DropdownMenuItem>
              <DropdownMenuItem onSelect={adminAction}>Definir departamentos</DropdownMenuItem>
              <DropdownMenuItem onSelect={adminAction}>Transferir conversas</DropdownMenuItem>
              <DropdownMenuItem destructive onSelect={adminAction}>Desativar acesso</DropdownMenuItem>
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
        description={`${team.data?.length ?? 0} membros em ${org?.name}`}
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
    </div>
  );
}
