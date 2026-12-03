import { useEffect, useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { addDays, format, set } from "date-fns";
import { useSession } from "@/app/session";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/primitives";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { UserAvatar, AVAILABILITY_LABEL } from "@/components/common/UserAvatar";
import { useAction, useDepartments, useTeam, qk } from "@/hooks/queries";
import { repo } from "@/services";
import { PRIORITY_META } from "@/components/common/StatusBadge";
import type { Priority } from "@/types/domain";
import { cn } from "@/lib/utils";

const toLocalInput = (d: Date) => format(d, "yyyy-MM-dd'T'HH:mm");

export function TransferDialog({ open, onOpenChange, conversationId }: { open: boolean; onOpenChange: (v: boolean) => void; conversationId: string }) {
  const { ctx } = useSession();
  const team = useTeam();
  const deps = useDepartments();
  const [userId, setUserId] = useState<string | null>(null);
  const [depId, setDepId] = useState<string>("");
  useEffect(() => {
    if (open) {
      setUserId(null);
      setDepId("");
    }
  }, [open]);
  const action = useAction(() => repo.transfer(ctx, conversationId, { userId, departmentId: depId || null }), {
    success: "Atendimento transferido.",
    invalidate: [qk.conversations(ctx.orgId)],
    onSuccess: () => onOpenChange(false),
  });
  const members = (team.data ?? []).filter((m) => m.active && (!depId || m.department_ids.includes(depId)));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Transferir atendimento</DialogTitle>
          <DialogDescription>Escolha o departamento e, opcionalmente, o atendente. Sem atendente, a conversa volta para a fila do departamento.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label>Departamento</Label>
          <Select value={depId || "any"} onValueChange={(v) => setDepId(v === "any" ? "" : v)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">Manter departamento atual</SelectItem>
              {deps.data?.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Atendente</Label>
          <div className="max-h-60 space-y-1 overflow-y-auto">
            <button onClick={() => setUserId(null)} className={cn("flex w-full items-center gap-2.5 rounded-sm border px-2.5 py-2 text-left text-[13px]", userId === null ? "border-primary/50 bg-selected" : "border-border hover:bg-surface-elevated")}>
              Fila do departamento (sem atendente)
            </button>
            {members.map((m) => (
              <button
                key={m.user_id}
                disabled={m.user_id === ctx.userId}
                onClick={() => setUserId(m.user_id)}
                className={cn("flex w-full items-center gap-2.5 rounded-sm border px-2.5 py-2 text-left disabled:opacity-50", userId === m.user_id ? "border-primary/50 bg-selected" : "border-border hover:bg-surface-elevated")}
              >
                <UserAvatar name={m.profile.full_name} size="sm" availability={m.availability} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium">{m.profile.full_name}</span>
                  <span className="block text-[11px] text-muted-foreground">
                    {AVAILABILITY_LABEL[m.availability]} · {m.stats.open_conversations} conversas abertas
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button loading={action.isPending} onClick={() => action.mutate(undefined)}>
            Transferir
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const fuSchema = z.object({
  reason: z.string().min(3, "Descreva o motivo."),
  planned_message: z.string().min(3, "Escreva a mensagem planejada."),
  scheduled_at: z.string().min(1),
  type: z.enum(["manual", "automated", "ai"]),
});

export function FollowupDialog({ open, onOpenChange, contactId, contactName }: { open: boolean; onOpenChange: (v: boolean) => void; contactId: string; contactName?: string }) {
  const { ctx } = useSession();
  const tomorrow = set(addDays(new Date(), 1), { hours: 10, minutes: 0, seconds: 0 });
  const form = useForm<z.infer<typeof fuSchema>>({
    resolver: zodResolver(fuSchema),
    values: { reason: "", planned_message: contactName ? `Olá ${contactName.split(" ")[0]}, tudo bem? Passando para dar continuidade ao nosso atendimento.` : "", scheduled_at: toLocalInput(tomorrow), type: "manual" },
  });
  const action = useAction(
    (v: z.infer<typeof fuSchema>) =>
      repo.createFollowup(ctx, { contact_id: contactId, reason: v.reason, planned_message: v.planned_message, type: v.type, scheduled_at: new Date(v.scheduled_at).toISOString(), assigned_user_id: v.type === "manual" ? ctx.userId : null }),
    { success: "Follow-up agendado.", invalidate: [qk.followups(ctx.orgId), qk.contact(ctx.orgId, contactId)], onSuccess: () => onOpenChange(false) },
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Agendar follow-up</DialogTitle>
          <DialogDescription>A execução é feita pelo backend (n8n) — não depende do navegador aberto.</DialogDescription>
        </DialogHeader>
        <form id="fu-form" onSubmit={form.handleSubmit((v) => action.mutate(v))} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Tipo</Label>
              <Controller
                control={form.control}
                name="type"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="manual">Manual</SelectItem>
                      <SelectItem value="automated">Automatizado</SelectItem>
                      <SelectItem value="ai">Inteligência artificial</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Data e hora</Label>
              <Input type="datetime-local" {...form.register("scheduled_at")} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Motivo</Label>
            <Input placeholder="Ex.: retomar negociação" {...form.register("reason")} />
            {form.formState.errors.reason && <p className="text-xs text-danger">{form.formState.errors.reason.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label>Mensagem planejada</Label>
            <Textarea rows={3} {...form.register("planned_message")} />
          </div>
        </form>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="fu-form" loading={action.isPending}>
            Agendar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const taskSchema = z.object({
  title: z.string().min(3, "Informe o título."),
  description: z.string().optional(),
  due_at: z.string().min(1),
  priority: z.enum(["low", "normal", "high", "urgent"]),
  kind: z.enum(["task", "call", "meeting", "followup"]),
  assigned_user_id: z.string(),
});

export function TaskDialog({ open, onOpenChange, contactId, opportunityId, defaultDue }: { open: boolean; onOpenChange: (v: boolean) => void; contactId?: string | null; opportunityId?: string | null; defaultDue?: Date }) {
  const { ctx } = useSession();
  const team = useTeam();
  const due = defaultDue ?? set(addDays(new Date(), 1), { hours: 9, minutes: 0, seconds: 0 });
  const form = useForm<z.infer<typeof taskSchema>>({
    resolver: zodResolver(taskSchema),
    values: { title: "", description: "", due_at: toLocalInput(due), priority: "normal", kind: "task", assigned_user_id: ctx.userId },
  });
  const action = useAction(
    (v: z.infer<typeof taskSchema>) =>
      repo.createTask(ctx, { ...v, priority: v.priority as Priority, due_at: new Date(v.due_at).toISOString(), contact_id: contactId ?? null, opportunity_id: opportunityId ?? null }),
    { success: "Tarefa criada.", invalidate: [qk.tasks(ctx.orgId)], onSuccess: () => onOpenChange(false) },
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Nova tarefa</DialogTitle>
        </DialogHeader>
        <form id="task-form" onSubmit={form.handleSubmit((v) => action.mutate(v))} className="space-y-3">
          <div className="space-y-1.5">
            <Label>Título</Label>
            <Input autoFocus placeholder="Ex.: Ligar para confirmar proposta" {...form.register("title")} />
            {form.formState.errors.title && <p className="text-xs text-danger">{form.formState.errors.title.message}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Prazo</Label>
              <Input type="datetime-local" {...form.register("due_at")} />
            </div>
            <div className="space-y-1.5">
              <Label>Tipo</Label>
              <Controller
                control={form.control}
                name="kind"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="task">Tarefa</SelectItem>
                      <SelectItem value="call">Ligação</SelectItem>
                      <SelectItem value="meeting">Reunião / atendimento</SelectItem>
                      <SelectItem value="followup">Retorno</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Prioridade</Label>
              <Controller
                control={form.control}
                name="priority"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(PRIORITY_META) as Priority[]).map((p) => (
                        <SelectItem key={p} value={p}>
                          {PRIORITY_META[p].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Responsável</Label>
              <Controller
                control={form.control}
                name="assigned_user_id"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {team.data?.filter((m) => m.active).map((m) => (
                        <SelectItem key={m.user_id} value={m.user_id}>
                          {m.profile.full_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Descrição</Label>
            <Textarea rows={2} {...form.register("description")} />
          </div>
          <p className="text-[11px] text-muted-foreground">Lembretes são enviados pelo backend conforme suas preferências de notificação.</p>
        </form>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="task-form" loading={action.isPending}>
            Criar tarefa
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
