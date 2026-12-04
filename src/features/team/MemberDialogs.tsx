import { useEffect, useState } from "react";
import { useSession } from "@/app/session";
import { ROLE_LABEL } from "@/config/permissions";
import { qk, useAction, useDepartments, useTeam } from "@/hooks/queries";
import { repo, type UpdateMemberInput } from "@/services";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox, Label } from "@/components/ui/primitives";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { TeamMember } from "@/types/domain";

const ROLES: NonNullable<UpdateMemberInput["role"]>[] = ["org_admin", "manager", "agent", "specialist"];
const UNASSIGN = "none";

export const memberName = (m: TeamMember) => m.profile.full_name?.trim() || m.profile.email;

function useInvalidateTeam() {
  const { ctx } = useSession();
  return [qk.team(ctx.orgId), qk.departments(ctx.orgId)];
}

/** Editar usuário: nome, cargo, perfil de acesso e departamentos. As regras são validadas no servidor. */
export function EditMemberDialog({ member, onClose }: { member: TeamMember | null; onClose: () => void }) {
  const { ctx } = useSession();
  const deps = useDepartments();
  const invalidate = useInvalidateTeam();
  const [fullName, setFullName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [role, setRole] = useState<NonNullable<UpdateMemberInput["role"]>>("agent");
  const [depIds, setDepIds] = useState<string[]>([]);

  useEffect(() => {
    if (!member) return;
    setFullName(member.profile.full_name ?? "");
    setJobTitle(member.profile.job_title ?? "");
    setRole(member.role === "superadmin" ? "org_admin" : member.role);
    setDepIds(member.department_ids ?? []);
  }, [member]);

  const save = useAction((input: UpdateMemberInput) => repo.updateMember(ctx, input), { invalidate, success: "Usuário atualizado.", onSuccess: onClose });
  const self = member?.user_id === ctx.userId;

  return (
    <Dialog open={!!member} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Editar usuário</DialogTitle>
          <DialogDescription>{member?.profile.email}</DialogDescription>
        </DialogHeader>
        <form
          id="member-form"
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!member || !fullName.trim() || save.isPending) return;
            save.mutate({ member_id: member.id, full_name: fullName, job_title: jobTitle, role: self ? undefined : role, department_ids: depIds });
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Nome</Label>
              <Input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} required />
            </div>
            <div className="space-y-1">
              <Label>Cargo</Label>
              <Input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} maxLength={120} placeholder="Opcional" />
            </div>
          </div>
          <div className="space-y-1">
            <Label>Perfil de acesso</Label>
            <Select value={role} onValueChange={(v) => setRole(v as typeof role)} disabled={self}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {self && <p className="text-[11px] text-muted-foreground">Você não pode alterar o próprio perfil de acesso.</p>}
          </div>
          <div className="space-y-1.5">
            <Label>Departamentos</Label>
            {deps.data?.length ? (
              <div className="grid grid-cols-2 gap-1.5">
                {deps.data.map((d) => (
                  <label key={d.id} className="flex items-center gap-2 text-[13px]">
                    <Checkbox checked={depIds.includes(d.id)} onCheckedChange={(v) => setDepIds((p) => (v ? [...p, d.id] : p.filter((x) => x !== d.id)))} />
                    {d.name}
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Nenhum departamento cadastrado.</p>
            )}
          </div>
        </form>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="member-form" disabled={!fullName.trim() || save.isPending}>
            {save.isPending ? "Salvando…" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Transferir conversas em aberto de um atendente para outro (ou deixar sem responsável). */
export function TransferMemberDialog({ member, onClose }: { member: TeamMember | null; onClose: () => void }) {
  const { ctx } = useSession();
  const team = useTeam();
  const invalidate = [...useInvalidateTeam(), ["conversations", ctx.orgId]];
  const [target, setTarget] = useState(UNASSIGN);
  useEffect(() => setTarget(UNASSIGN), [member]);
  const others = (team.data ?? []).filter((m) => m.active && m.user_id !== member?.user_id && m.role !== "superadmin");
  const move = useAction((to: string | null) => repo.transferMemberConversations(ctx, member!.user_id, to), {
    invalidate,
    success: (r) => (r.moved ? `${r.moved} ${r.moved === 1 ? "conversa transferida" : "conversas transferidas"}.` : "Nenhuma conversa em aberto para transferir."),
    onSuccess: onClose,
  });

  return (
    <Dialog open={!!member} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Transferir conversas</DialogTitle>
          <DialogDescription>
            As conversas em aberto de {member ? memberName(member) : ""} ({member?.stats.open_conversations ?? 0}) passam para quem você escolher.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label>Transferir para</Label>
          <Select value={target} onValueChange={setTarget}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={UNASSIGN}>Sem responsável (fila)</SelectItem>
              {others.map((m) => (
                <SelectItem key={m.user_id} value={m.user_id}>
                  {memberName(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => move.mutate(target === UNASSIGN ? null : target)} disabled={move.isPending}>
            {move.isPending ? "Transferindo…" : "Transferir"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Desativar ou reativar o acesso. Desativado, o usuário perde o acesso à organização na hora. */
export function ToggleAccessDialog({ member, onClose }: { member: TeamMember | null; onClose: () => void }) {
  const { ctx } = useSession();
  const invalidate = useInvalidateTeam();
  const deactivate = !!member?.active;
  const run = useAction(() => repo.updateMember(ctx, { member_id: member!.id, active: !deactivate }), {
    invalidate,
    success: deactivate ? "Acesso desativado." : "Acesso reativado.",
    onSuccess: onClose,
  });

  return (
    <Dialog open={!!member} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{deactivate ? "Desativar acesso" : "Reativar acesso"}</DialogTitle>
          <DialogDescription>
            {deactivate
              ? `${member ? memberName(member) : ""} deixa de acessar a organização imediatamente. ${member?.stats.open_conversations ? `Há ${member.stats.open_conversations} conversa(s) em aberto com essa pessoa: transfira antes, se necessário.` : ""}`
              : `${member ? memberName(member) : ""} volta a acessar a organização com o mesmo perfil.`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant={deactivate ? "danger" : "default"} onClick={() => run.mutate(undefined)} disabled={run.isPending}>
            {run.isPending ? "Salvando…" : deactivate ? "Desativar" : "Reativar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
