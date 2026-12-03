import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Check, ExternalLink, Pencil, Plus, Sparkles, Tag as TagIcon, X, CalendarClock, ListTodo, Info } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/app/session";
import { repo } from "@/services";
import { qk, useAction, useDepartments, usePipelines, useStages, useTags, useTasks, useTeam } from "@/hooks/queries";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox, Separator, Skeleton } from "@/components/ui/primitives";
import { UserAvatar } from "@/components/common/UserAvatar";
import { AiStatusDot, PRIORITY_META, TagPill } from "@/components/common/StatusBadge";
import { ActivityTimeline } from "@/components/common/ActivityTimeline";
import { Field, SectionTitle } from "@/components/common/Cards";
import { dateShort, money, relative } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import type { Contact, Priority } from "@/types/domain";
import { cn } from "@/lib/utils";


function InlineEdit({ value, onSave, placeholder, className }: { value: string; onSave: (v: string) => void; placeholder?: string; className?: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (!editing)
    return (
      <button onClick={() => { setDraft(value); setEditing(true); }} className={cn("group flex min-w-0 items-center gap-1.5 rounded-[6px] px-1 -mx-1 text-left hover:bg-surface-elevated", className)}>
        <span className={cn("truncate", !value && "text-muted-foreground")}>{value || placeholder}</span>
        <Pencil className="h-3 w-3 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
      </button>
    );
  const commit = () => {
    setEditing(false);
    if (draft.trim() !== value) onSave(draft.trim());
  };
  return (
    <div className="flex items-center gap-1">
      <Input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") setEditing(false); }} className="h-7 text-[13px]" />
      <Button size="icon-xs" variant="ghost" onClick={commit} aria-label="Salvar">
        <Check />
      </Button>
    </div>
  );
}

export function AiInsightsCard({ contact }: { contact: Contact }) {
  const ins = contact.ai_insights;
  return (
    <div className="ring-gradient-brand rounded-md bg-surface-elevated/60 p-3">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold">
        <Sparkles className="h-3.5 w-3.5 text-primary dark:text-[#b48af7]" />
        <span className="text-gradient-brand">Resumo da IA</span>
        {ins && <span className="ml-auto text-[10px] font-normal text-muted-foreground">{relative(ins.updated_at)}</span>}
      </div>
      {ins ? (
        <>
          <p className="text-[13px] leading-relaxed">{ins.summary}</p>
          {ins.collected.length > 0 && (
            <dl className="mt-2.5 grid gap-1.5">
              {ins.collected.map((c) => (
                <div key={c.label} className="flex justify-between gap-3 text-xs">
                  <dt className="text-muted-foreground">{c.label}</dt>
                  <dd className="text-right font-medium">{c.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">Nenhuma informação coletada pela IA para este contato ainda.</p>
      )}
      <Button
        variant="link"
        size="xs"
        className="mt-2 h-auto text-xs"
        onClick={() =>
          toast.info("Solicitação enviada ao n8n.", {
            description: "Executado pelo workflow via POST /webhook/crm/summarize-conversation.",
          })
        }
      >
        Atualizar resumo
      </Button>
    </div>
  );
}

export function ContactDetails({ contactId, onClose }: { contactId: string; onClose?: () => void }) {
  const { ctx, can } = useSession();
  const contactQ = useQuery({ queryKey: qk.contact(ctx.orgId, contactId), queryFn: () => repo.getContact(ctx, contactId) });
  const team = useTeam();
  const deps = useDepartments();
  const tags = useTags();
  const tasks = useTasks();
  const pipes = usePipelines();
  const stages = useStages(pipes.data?.find((p) => p.is_default)?.id);
  const opps = useQuery({ queryKey: ["opportunities", ctx.orgId, "contact", contactId], queryFn: () => repo.listContactOpportunities(ctx, contactId) });
  const notes = useQuery({ queryKey: ["contact", ctx.orgId, contactId, "notes"], queryFn: () => repo.listNotes(ctx, contactId) });
  const acts = useQuery({ queryKey: ["contact", ctx.orgId, contactId, "activities"], queryFn: () => repo.listActivities(ctx, { contactId, limit: 8 }) });
  const [noteText, setNoteText] = useState("");

  const update = useAction((patch: Partial<Contact>) => repo.updateContact(ctx, contactId, patch), {
    success: "Contato atualizado.",
    invalidate: [qk.contact(ctx.orgId, contactId), qk.conversations(ctx.orgId), qk.contacts(ctx.orgId)],
  });
  const addNote = useAction((t: string) => repo.addNote(ctx, contactId, t), {
    success: "Nota adicionada.",
    invalidate: [["contact", ctx.orgId, contactId]],
    onSuccess: () => setNoteText(""),
  });
  const toggleTask = useAction(({ id, done }: { id: string; done: boolean }) => repo.setTaskStatus(ctx, id, done), { invalidate: [qk.tasks(ctx.orgId)] });

  const c = contactQ.data;
  if (!c)
    return (
      <div className="space-y-3 p-4">
        <Skeleton className="h-12 w-12 rounded-full" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  const editable = can("contacts.edit");
  const openOpp = opps.data?.find((o) => o.status === "open") ?? opps.data?.[0];
  const stage = stages.data?.find((s) => s.id === openOpp?.stage_id);
  const pendingTasks = (tasks.data ?? []).filter((t) => t.contact_id === contactId && t.status === "pending");
  const contactTags = (tags.data ?? []).filter((t) => c.tag_ids.includes(t.id));

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <span className="text-[13px] font-semibold">Informações do cliente</span>
        <div className="flex gap-1">
          <Button asChild size="xs" variant="ghost">
            <Link to={`/app/contacts/${c.id}`}>
              <ExternalLink /> Ficha completa
            </Link>
          </Button>
          {onClose && (
            <Button size="icon-xs" variant="ghost" onClick={onClose} aria-label="Fechar painel">
              <X />
            </Button>
          )}
        </div>
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        <div className="flex items-start gap-3">
          <UserAvatar name={c.name} src={c.avatar_url} size="lg" />
          <div className="min-w-0 flex-1 space-y-0.5">
            {editable ? <InlineEdit value={c.name} onSave={(name) => name && update.mutate({ name })} className="text-sm font-semibold" /> : <p className="text-sm font-semibold">{c.name}</p>}
            <p className="num text-xs text-muted-foreground">{formatPhone(c.phone)}</p>
            <div className="pt-1">
              <AiStatusDot enabled={c.ai_enabled} />
            </div>
          </div>
        </div>

        <AiInsightsCard contact={c} />

        <div className="grid grid-cols-2 gap-x-3 gap-y-3">
          <Field label="E-mail" className="col-span-2">
            {editable ? <InlineEdit value={c.email ?? ""} placeholder="Adicionar e-mail" onSave={(email) => update.mutate({ email: email || null })} /> : c.email || "—"}
          </Field>
          <Field label="Empresa" className="col-span-2">
            {editable ? <InlineEdit value={c.company ?? ""} placeholder="Adicionar empresa" onSave={(company) => update.mutate({ company: company || null })} /> : c.company || "—"}
          </Field>
          <Field label="Responsável" className="col-span-2">
            <Select disabled={!editable} value={c.assigned_user_id ?? "none"} onValueChange={(v) => update.mutate({ assigned_user_id: v === "none" ? null : v })}>
              <SelectTrigger className="h-8">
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
          </Field>
          <Field label="Departamento">
            <Select disabled={!editable} value={c.department_id ?? "none"} onValueChange={(v) => update.mutate({ department_id: v === "none" ? null : v })}>
              <SelectTrigger className="h-8">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">—</SelectItem>
                {deps.data?.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Prioridade">
            <Select disabled={!editable} value={c.priority} onValueChange={(v) => update.mutate({ priority: v as Priority })}>
              <SelectTrigger className="h-8">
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
          </Field>
        </div>

        <div className="space-y-2">
          <SectionTitle
            action={
              editable && (
                <Popover>
                  <PopoverTrigger asChild>
                    <Button size="icon-xs" variant="ghost" aria-label="Editar etiquetas">
                      <Plus />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-56 p-1.5">
                    {tags.data?.map((t) => {
                      const on = c.tag_ids.includes(t.id);
                      return (
                        <label key={t.id} className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-[13px] hover:bg-surface-elevated">
                          <Checkbox checked={on} onCheckedChange={() => update.mutate({ tag_ids: on ? c.tag_ids.filter((x) => x !== t.id) : [...c.tag_ids, t.id] })} />
                          <span className="h-2 w-2 rounded-full" style={{ background: t.color }} />
                          {t.name}
                        </label>
                      );
                    })}
                  </PopoverContent>
                </Popover>
              )
            }
          >
            Etiquetas
          </SectionTitle>
          <div className="flex flex-wrap gap-1">
            {contactTags.length ? contactTags.map((t) => <TagPill key={t.id} tag={t} />) : <span className="flex items-center gap-1 text-xs text-muted-foreground"><TagIcon className="h-3 w-3" /> Sem etiquetas</span>}
          </div>
        </div>

        <Separator />

        <div className="space-y-3">
          <SectionTitle>Comercial</SectionTitle>
          {openOpp ? (
            <Link to={`/app/crm?opportunity=${openOpp.id}`} className="block rounded-md border border-border p-2.5 transition-colors hover:bg-surface-elevated">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[13px] font-medium">{openOpp.title}</span>
                <span className="num text-[13px] font-semibold">{money(openOpp.estimated_value)}</span>
              </div>
              {stage && (
                <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="h-2 w-2 rounded-full" style={{ background: stage.color }} />
                  {stage.name} · {openOpp.probability}%
                </div>
              )}
            </Link>
          ) : (
            <p className="text-xs text-muted-foreground">Nenhuma oportunidade vinculada.</p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Origem">{c.source.source}</Field>
            <Field label="Campanha">
              <span className="block truncate" title={c.source.utm_campaign}>{c.source.utm_campaign ?? "—"}</span>
            </Field>
            <Field label="Cadastro">{dateShort(c.created_at)}</Field>
            <Field label="Último contato">{relative(c.last_interaction_at)}</Field>
            <Field label="Próximo follow-up" className="col-span-2">
              {c.next_followup_at ? (
                <span className="flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5 text-accent" />{relative(c.next_followup_at)}</span>
              ) : (
                "—"
              )}
            </Field>
          </div>
        </div>

        {Object.keys(c.custom_fields).length > 0 && (
          <div className="space-y-2">
            <SectionTitle>Campos personalizados</SectionTitle>
            <div className="grid grid-cols-2 gap-3">
              {Object.entries(c.custom_fields).map(([k, v]) => (
                <Field key={k} label={k}>
                  {v}
                </Field>
              ))}
            </div>
          </div>
        )}

        <Separator />

        <div className="space-y-2">
          <SectionTitle>Tarefas pendentes</SectionTitle>
          {pendingTasks.length === 0 ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><ListTodo className="h-3.5 w-3.5" /> Nenhuma tarefa pendente.</p>
          ) : (
            pendingTasks.map((t) => (
              <label key={t.id} className="flex cursor-pointer items-start gap-2 rounded-sm p-1 hover:bg-surface-elevated">
                <Checkbox className="mt-0.5" checked={false} onCheckedChange={() => toggleTask.mutate({ id: t.id, done: true })} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px]">{t.title}</span>
                  <span className={cn("text-[11px]", t.due_at < new Date().toISOString() ? "text-danger" : "text-muted-foreground")}>{relative(t.due_at)}</span>
                </span>
              </label>
            ))
          )}
        </div>

        <div className="space-y-2">
          <SectionTitle>Anotações</SectionTitle>
          {editable && (
            <div className="space-y-1.5">
              <Textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} rows={2} placeholder="Adicionar anotação sobre o contato…" className="text-xs" />
              {noteText.trim() && (
                <Button size="xs" onClick={() => addNote.mutate(noteText.trim())} loading={addNote.isPending}>
                  Salvar anotação
                </Button>
              )}
            </div>
          )}
          {notes.data?.map((n) => (
            <div key={n.id} className="rounded-sm border border-border bg-surface-elevated/50 p-2.5">
              <p className="whitespace-pre-wrap text-[13px]">{n.content}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {n.author_name} · {relative(n.created_at)}
              </p>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <SectionTitle>Histórico de atividades</SectionTitle>
          <ActivityTimeline items={acts.data ?? []} />
        </div>

        <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
          <Info className="mt-px h-3 w-3 shrink-0" />
          Etapa comercial e status do atendimento são independentes: finalizar uma conversa não altera a oportunidade.
        </p>
      </div>
    </div>
  );
}
