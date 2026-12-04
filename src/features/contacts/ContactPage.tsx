import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CalendarClock, ListPlus, Mail, MessageSquare, Phone, Building2, Shield } from "lucide-react";
import { useSession } from "@/app/session";
import { repo } from "@/services";
import { useContact, useFollowups, usePipelines, useStages, useTags, useTasks, useTeam } from "@/hooks/queries";
import { ScrollPage } from "@/components/layout/AppShell";
import { Card, Field, SectionTitle } from "@/components/common/Cards";
import { ErrorState, LoadingSkeleton, EmptyState } from "@/components/common/States";
import { UserAvatar } from "@/components/common/UserAvatar";
import { AiStatusDot, ConversationStatusBadge, FollowupStatusBadge, PriorityBadge, TagPill } from "@/components/common/StatusBadge";
import { ActivityTimeline } from "@/components/common/ActivityTimeline";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FollowupDialog, TaskDialog } from "@/features/shared/dialogs";
import { dateShort, dateTime, money, relative } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { AiInsightsCard } from "./ContactDetails";

export function ContactPage() {
  const { contactId = "" } = useParams();
  const { ctx } = useSession();
  const contact = useContact(contactId);
  const team = useTeam();
  const tags = useTags();
  const tasks = useTasks();
  const followups = useFollowups();
  const pipes = usePipelines();
  const stages = useStages(pipes.data?.find((p) => p.is_default)?.id);
  const convs = useQuery({ queryKey: ["contact", ctx.orgId, contactId, "convs"], queryFn: () => repo.listContactConversations(ctx, contactId) });
  const opps = useQuery({ queryKey: ["opportunities", ctx.orgId, "contact", contactId], queryFn: () => repo.listContactOpportunities(ctx, contactId) });
  const notes = useQuery({ queryKey: ["contact", ctx.orgId, contactId, "notes"], queryFn: () => repo.listNotes(ctx, contactId) });
  const acts = useQuery({ queryKey: ["contact", ctx.orgId, contactId, "activities", "all"], queryFn: () => repo.listActivities(ctx, { contactId, limit: 100 }) });
  const [taskOpen, setTaskOpen] = useState(false);
  const [fuOpen, setFuOpen] = useState(false);

  if (contact.isError) return <ErrorState error={contact.error} onRetry={() => contact.refetch()} />;
  const c = contact.data;
  if (!c) return <LoadingSkeleton rows={6} className="p-6" />;
  const assignee = team.data?.find((m) => m.user_id === c.assigned_user_id)?.profile.full_name;
  const myTasks = (tasks.data ?? []).filter((t) => t.contact_id === c.id);
  const myFus = (followups.data ?? []).filter((f) => f.contact_id === c.id);

  return (
    <ScrollPage>
      <div className="border-b border-border px-4 py-4 md:px-6">
        <Link to="/app/contacts" className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> Contatos
        </Link>
        <div className="flex flex-wrap items-center gap-4">
          <UserAvatar name={c.name} src={c.avatar_url} size="xl" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight">{c.name}</h1>
              <PriorityBadge priority={c.priority} />
              <AiStatusDot enabled={c.ai_enabled} />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
              <span className="num flex items-center gap-1.5"><Phone className="h-3.5 w-3.5" />{formatPhone(c.phone)}</span>
              {c.email && <span className="flex items-center gap-1.5"><Mail className="h-3.5 w-3.5" />{c.email}</span>}
              {c.company && <span className="flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5" />{c.company}</span>}
            </div>
            <div className="mt-2 flex flex-wrap gap-1">{c.tag_ids.map((t) => tags.data?.find((x) => x.id === t)).filter(Boolean).map((t) => <TagPill key={t!.id} tag={t!} />)}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            {convs.data?.[0] && (
              <Button asChild size="sm">
                <Link to={`/app/inbox/${convs.data[0].id}`}>
                  <MessageSquare /> Abrir conversa
                </Link>
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => setFuOpen(true)}>
              <CalendarClock /> Follow-up
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setTaskOpen(true)}>
              <ListPlus /> Tarefa
            </Button>
          </div>
        </div>
      </div>

      <div className="grid gap-4 p-4 md:p-6 xl:grid-cols-[1fr_360px]">
        <Tabs defaultValue="overview">
          <TabsList variant="line">
            <TabsTrigger value="overview">Visão geral</TabsTrigger>
            <TabsTrigger value="conversations">Conversas ({convs.data?.length ?? 0})</TabsTrigger>
            <TabsTrigger value="opportunities">Oportunidades ({opps.data?.length ?? 0})</TabsTrigger>
            <TabsTrigger value="tasks">Tarefas e agenda</TabsTrigger>
            <TabsTrigger value="notes">Notas</TabsTrigger>
            <TabsTrigger value="history">Histórico</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="space-y-4 pt-4">
            <Card className="grid grid-cols-2 gap-4 p-4 md:grid-cols-3">
              <Field label="Responsável">{assignee ?? "—"}</Field>
              <Field label="Cadastro">{dateTime(c.created_at)}</Field>
              <Field label="Última interação">{relative(c.last_interaction_at)}</Field>
              <Field label="Próximo follow-up">{c.next_followup_at ? dateTime(c.next_followup_at) : "—"}</Field>
              <Field label="Atualizado em">{dateTime(c.updated_at)}</Field>
              <Field label="Referência legada">
                <span className="font-mono text-xs">{c.legacy_contact_reference ?? "—"}</span>
              </Field>
              {Object.entries(c.custom_fields).map(([k, v]) => (
                <Field key={k} label={k}>
                  {v}
                </Field>
              ))}
            </Card>
            <Card className="space-y-3 p-4">
              <SectionTitle>Informações de origem</SectionTitle>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <Field label="Origem">{c.source.source}</Field>
                <Field label="utm_source">{c.source.utm_source ?? "—"}</Field>
                <Field label="utm_medium">{c.source.utm_medium ?? "—"}</Field>
                <Field label="utm_campaign"><span className="break-all">{c.source.utm_campaign ?? "—"}</span></Field>
                <Field label="Campaign ID"><span className="font-mono text-xs">{c.source.campaign_id ?? "—"}</span></Field>
                <Field label="Ad ID"><span className="font-mono text-xs">{c.source.ad_id ?? "—"}</span></Field>
                <Field label="Página de origem">{c.source.landing_page ?? "—"}</Field>
                <Field label="Aquisição">{dateShort(c.source.acquired_at)}</Field>
              </div>
            </Card>
          </TabsContent>
          <TabsContent value="conversations" className="space-y-2 pt-4">
            {convs.data?.length === 0 && <EmptyState compact icon={MessageSquare} title="Nenhuma conversa" />}
            {convs.data?.map((cv) => (
              <Link key={cv.id} to={`/app/inbox/${cv.id}`} className="flex items-center gap-3 rounded-md border border-border bg-surface p-3 hover:bg-surface-elevated">
                <MessageSquare className="h-4 w-4 text-success/80" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px]">{cv.last_message_preview}</div>
                  <div className="text-[11px] text-muted-foreground">WhatsApp · aberta {relative(cv.opened_at)}</div>
                </div>
                <ConversationStatusBadge status={cv.status} />
              </Link>
            ))}
          </TabsContent>
          <TabsContent value="opportunities" className="space-y-2 pt-4">
            {opps.data?.length === 0 && <EmptyState compact title="Nenhuma oportunidade" />}
            {opps.data?.map((o) => {
              const st = stages.data?.find((s) => s.id === o.stage_id);
              return (
                <Link key={o.id} to={`/app/crm?opportunity=${o.id}`} className="flex items-center gap-3 rounded-md border border-border bg-surface p-3 hover:bg-surface-elevated">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: st?.color }} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium">{o.title}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {st?.name} · {o.probability}% {o.lost_reason && `· ${o.lost_reason}`}
                    </div>
                  </div>
                  <span className="num font-semibold">{money(o.estimated_value)}</span>
                </Link>
              );
            })}
          </TabsContent>
          <TabsContent value="tasks" className="space-y-4 pt-4">
            <div className="space-y-2">
              <SectionTitle>Tarefas</SectionTitle>
              {myTasks.length === 0 && <p className="text-xs text-muted-foreground">Nenhuma tarefa.</p>}
              {myTasks.map((t) => (
                <div key={t.id} className="flex items-center gap-2 rounded-sm border border-border bg-surface p-2.5 text-[13px]">
                  <span className={t.status === "done" ? "text-muted-foreground line-through" : ""}>{t.title}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{dateTime(t.due_at)}</span>
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <SectionTitle>Follow-ups e agendamentos</SectionTitle>
              {myFus.length === 0 && <p className="text-xs text-muted-foreground">Nenhum follow-up.</p>}
              {myFus.map((f) => (
                <div key={f.id} className="flex items-center gap-2 rounded-sm border border-border bg-surface p-2.5 text-[13px]">
                  <span className="truncate">{f.reason}</span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">{dateTime(f.scheduled_at)}</span>
                  <FollowupStatusBadge status={f.status} />
                </div>
              ))}
            </div>
          </TabsContent>
          <TabsContent value="notes" className="space-y-2 pt-4">
            {notes.data?.length === 0 && <p className="text-xs text-muted-foreground">Nenhuma nota.</p>}
            {notes.data?.map((n) => (
              <Card key={n.id} className="p-3">
                <p className="whitespace-pre-wrap text-[13px]">{n.content}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {n.author_name}{n.source === "chat" ? " · nota do chat" : ""} · {dateTime(n.created_at)}
                </p>
              </Card>
            ))}
          </TabsContent>
          <TabsContent value="history" className="pt-4">
            <p className="mb-3 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Shield className="h-3.5 w-3.5" /> Alterações também ficam registradas na trilha de auditoria da organização.
            </p>
            <ActivityTimeline items={acts.data ?? []} />
          </TabsContent>
        </Tabs>
        <div className="space-y-4">
          <AiInsightsCard contact={c} />
        </div>
      </div>
      <TaskDialog open={taskOpen} onOpenChange={setTaskOpen} contactId={c.id} />
      <FollowupDialog open={fuOpen} onOpenChange={setFuOpen} contactId={c.id} contactName={c.name} />
    </ScrollPage>
  );
}
