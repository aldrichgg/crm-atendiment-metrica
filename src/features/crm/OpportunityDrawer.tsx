import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, ExternalLink, ListPlus, MessageSquare, Trophy, XCircle } from "lucide-react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useSession } from "@/app/session";
import { repo } from "@/services";
import { qk, useAction, useTasks, useTeam } from "@/hooks/queries";
import { SheetContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge, Label, Separator } from "@/components/ui/primitives";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UserAvatar } from "@/components/common/UserAvatar";
import { ActivityTimeline } from "@/components/common/ActivityTimeline";
import { Field } from "@/components/common/Cards";
import { AiInsightsCard } from "@/features/contacts/ContactDetails";
import { TaskDialog } from "@/features/shared/dialogs";
import { dateShort, relative } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import type { Stage } from "@/types/domain";
import type { OppView } from "./LeadCard";

export function OpportunityDrawer({ opp, stages, onClose, onMoveStage }: { opp: OppView | null; stages: Stage[]; onClose: () => void; onMoveStage: (stageId: string) => void }) {
  const { ctx, can } = useSession();
  const team = useTeam();
  const tasks = useTasks();
  const [taskOpen, setTaskOpen] = useState(false);
  const [note, setNote] = useState("");
  const conv = useQuery({ queryKey: ["contact", ctx.orgId, opp?.contact_id, "convs"], queryFn: () => repo.listContactConversations(ctx, opp!.contact_id), enabled: !!opp });
  const notes = useQuery({ queryKey: ["contact", ctx.orgId, opp?.contact_id, "notes"], queryFn: () => repo.listNotes(ctx, opp!.contact_id), enabled: !!opp });
  const acts = useQuery({ queryKey: ["contact", ctx.orgId, opp?.contact_id, "activities"], queryFn: () => repo.listActivities(ctx, { contactId: opp!.contact_id, opportunityId: opp!.id }), enabled: !!opp });
  const update = useAction((patch: Parameters<typeof repo.updateOpportunity>[2]) => repo.updateOpportunity(ctx, opp!.id, patch), {
    success: "Oportunidade atualizada.",
    invalidate: [["opportunities", ctx.orgId]],
  });
  const addNote = useAction((t: string) => repo.addNote(ctx, opp!.contact_id, t), { success: "Nota adicionada.", invalidate: [["contact", ctx.orgId]], onSuccess: () => setNote("") });
  const editable = can("crm.edit");
  const stage = stages.find((s) => s.id === opp?.stage_id);
  const won = stages.find((s) => s.kind === "won");
  const lost = stages.find((s) => s.kind === "lost");

  return (
    <DialogPrimitive.Root open={!!opp} onOpenChange={(v) => !v && onClose()}>
      {opp && (
        <SheetContent aria-describedby={undefined}>
          <div className="border-b border-border p-4 pr-10">
            <DialogPrimitive.Title className="text-base font-semibold">{opp.title}</DialogPrimitive.Title>
            <div className="mt-2 flex items-center gap-2.5">
              <UserAvatar name={opp.contact.name} size="md" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium">{opp.contact.name}</div>
                <div className="num text-xs text-muted-foreground">{formatPhone(opp.contact.phone)}</div>
              </div>
              {stage && (
                <Badge>
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: stage.color }} />
                  {stage.name}
                </Badge>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {conv.data?.[0] && (
                <Button asChild size="sm" variant="secondary">
                  <Link to={`/app/inbox/${conv.data[0].id}`}>
                    <MessageSquare /> Abrir atendimento
                  </Link>
                </Button>
              )}
              <Button asChild size="sm" variant="ghost">
                <Link to={`/app/contacts/${opp.contact_id}`}>
                  <ExternalLink /> Ficha do contato
                </Link>
              </Button>
              {editable && opp.status === "open" && (
                <>
                  {won && (
                    <Button size="sm" variant="success" onClick={() => onMoveStage(won.id)}>
                      <Trophy /> Registrar conversão
                    </Button>
                  )}
                  {lost && (
                    <Button size="sm" variant="ghost" className="text-danger" onClick={() => onMoveStage(lost.id)}>
                      <XCircle /> Marcar perda
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>

          <Tabs defaultValue="data" className="flex min-h-0 flex-1 flex-col">
            <TabsList variant="line" className="px-4">
              <TabsTrigger value="data">Dados</TabsTrigger>
              <TabsTrigger value="history">Histórico</TabsTrigger>
              <TabsTrigger value="notes">Notas</TabsTrigger>
              <TabsTrigger value="tasks">Tarefas</TabsTrigger>
            </TabsList>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <TabsContent value="data" className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>Valor estimado (R$)</Label>
                    <Input type="number" disabled={!editable} defaultValue={opp.estimated_value} onBlur={(e) => Number(e.target.value) !== opp.estimated_value && update.mutate({ estimated_value: Number(e.target.value) })} />
                  </div>
                  <div className="space-y-1">
                    <Label>Probabilidade (%)</Label>
                    <Input type="number" min={0} max={100} disabled={!editable} defaultValue={opp.probability} onBlur={(e) => Number(e.target.value) !== opp.probability && update.mutate({ probability: Math.max(0, Math.min(100, Number(e.target.value))) })} />
                  </div>
                  <div className="space-y-1">
                    <Label>Previsão de fechamento</Label>
                    <Input type="date" disabled={!editable} defaultValue={opp.expected_close_date?.slice(0, 10)} onBlur={(e) => update.mutate({ expected_close_date: e.target.value ? new Date(e.target.value).toISOString() : null })} />
                  </div>
                  <div className="space-y-1">
                    <Label>Responsável</Label>
                    <Select disabled={!editable} value={opp.assigned_user_id ?? "none"} onValueChange={(v) => update.mutate({ assigned_user_id: v === "none" ? null : v })}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Sem responsável</SelectItem>
                        {team.data?.map((m) => (
                          <SelectItem key={m.user_id} value={m.user_id}>
                            {m.profile.full_name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-2 space-y-1">
                    <Label>Etapa atual</Label>
                    <Select disabled={!editable} value={opp.stage_id} onValueChange={onMoveStage}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {stages.map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <Field label="Origem">{opp.source}</Field>
                  <Field label="Criada em">{dateShort(opp.created_at)}</Field>
                  <Field label="Na etapa há">{relative(opp.stage_entered_at).replace("há ", "")}</Field>
                </div>
                {opp.status === "lost" && (
                  <div className="rounded-sm border border-danger/30 bg-danger/10 p-3 text-[13px]">
                    <span className="font-medium text-danger">Motivo da perda:</span> {opp.lost_reason ?? "Não informado"}
                  </div>
                )}
                <Separator />
                <AiInsightsCard contact={opp.contact} />
              </TabsContent>
              <TabsContent value="history">
                <ActivityTimeline items={acts.data ?? []} />
              </TabsContent>
              <TabsContent value="notes" className="space-y-3">
                {can("contacts.edit") && (
                  <div className="space-y-2">
                    <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Escreva uma nota…" />
                    <Button size="sm" disabled={!note.trim()} loading={addNote.isPending} onClick={() => addNote.mutate(note.trim())}>
                      Adicionar nota
                    </Button>
                  </div>
                )}
                {notes.data?.length === 0 && <p className="text-xs text-muted-foreground">Nenhuma nota.</p>}
                {notes.data?.map((n) => (
                  <div key={n.id} className="rounded-sm border border-border p-3">
                    <p className="whitespace-pre-wrap text-[13px]">{n.content}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {n.author_name}{n.source === "chat" ? " · nota do chat" : ""} · {relative(n.created_at)}
                    </p>
                  </div>
                ))}
              </TabsContent>
              <TabsContent value="tasks" className="space-y-2">
                <Button size="sm" variant="secondary" onClick={() => setTaskOpen(true)}>
                  <ListPlus /> Nova tarefa
                </Button>
                {(tasks.data ?? [])
                  .filter((t) => t.contact_id === opp.contact_id)
                  .map((t) => (
                    <div key={t.id} className="flex items-center gap-2 rounded-sm border border-border p-2.5 text-[13px]">
                      <CalendarClock className="h-4 w-4 text-muted-foreground" />
                      <span className={t.status === "done" ? "line-through text-muted-foreground" : ""}>{t.title}</span>
                      <span className="ml-auto text-xs text-muted-foreground">{relative(t.due_at)}</span>
                    </div>
                  ))}
              </TabsContent>
            </div>
          </Tabs>
          <TaskDialog open={taskOpen} onOpenChange={setTaskOpen} contactId={opp.contact_id} opportunityId={opp.id} />
        </SheetContent>
      )}
    </DialogPrimitive.Root>
  );
}

export const LOST_REASONS = ["Preço acima do orçamento", "Escolheu concorrente", "Sem resposta", "Fora da área de atendimento", "Adiou a decisão", "Outro"];

export { qk };
