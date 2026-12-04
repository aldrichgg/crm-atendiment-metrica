import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { addDays, endOfDay, format, isToday, isTomorrow, startOfDay } from "date-fns";
import { CalendarClock, CheckSquare, ListPlus, Phone, Users, Video } from "lucide-react";
import { useSession } from "@/app/session";
import { repo } from "@/services";
import { qk, useAction, useTasks, useTeam } from "@/hooks/queries";
import { ScrollPage } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/common/Cards";
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/common/States";
import { PriorityBadge } from "@/components/common/StatusBadge";
import { UserAvatar } from "@/components/common/UserAvatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/primitives";
import { TaskDialog } from "@/features/shared/dialogs";
import { dayLabel, relative, timeOnly } from "@/lib/format";
import { cn, groupBy } from "@/lib/utils";
import type { Task } from "@/types/domain";

const FILTERS = [
  { key: "mine", label: "Minhas tarefas" },
  { key: "team", label: "Tarefas da equipe" },
  { key: "pending", label: "Pendentes" },
  { key: "overdue", label: "Vencidas" },
  { key: "today", label: "Hoje" },
  { key: "next", label: "Próximos dias" },
  { key: "done", label: "Concluídas" },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

export const KIND_ICON = { task: CheckSquare, call: Phone, meeting: Video, followup: CalendarClock } as const;

export function TasksPage() {
  const { ctx } = useSession();
  const [params, setParams] = useSearchParams();
  const tasks = useTasks();
  const team = useTeam();
  const contacts = useQuery({ queryKey: ["contacts", ctx.orgId, "all-mini"], queryFn: () => repo.listContacts(ctx, { page: 1, pageSize: 2000, sort: { field: "name", dir: "asc" } }) });
  const [filter, setFilter] = useState<FilterKey>("mine");
  const contactName = useMemo(() => new Map((contacts.data?.items ?? []).map((c) => [c.id, c.name])), [contacts.data]);
  const names = useMemo(() => new Map((team.data ?? []).map((m) => [m.user_id, m.profile.full_name])), [team.data]);
  const toggle = useAction(({ id, done }: { id: string; done: boolean }) => repo.setTaskStatus(ctx, id, done), {
    success: (_, a) => (a.done ? "Tarefa concluída." : "Tarefa reaberta."),
    invalidate: [qk.tasks(ctx.orgId)],
  });

  const now = new Date();
  const nowIso = now.toISOString();
  const rows = useMemo(() => {
    const all = tasks.data ?? [];
    const pred: Record<FilterKey, (t: Task) => boolean> = {
      mine: (t) => t.assigned_user_id === ctx.userId && t.status === "pending",
      team: (t) => t.status === "pending" && t.assigned_user_id !== ctx.userId,
      pending: (t) => t.status === "pending",
      overdue: (t) => t.status === "pending" && t.due_at < nowIso,
      today: (t) => t.status === "pending" && isToday(new Date(t.due_at)),
      next: (t) => t.status === "pending" && t.due_at > endOfDay(now).toISOString() && t.due_at < addDays(startOfDay(now), 8).toISOString(),
      done: (t) => t.status === "done",
    };
    return all.filter(pred[filter]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks.data, filter, ctx.userId]);

  const overdue = rows.filter((t) => t.status === "pending" && t.due_at < nowIso);
  const upcoming = rows.filter((t) => !(t.status === "pending" && t.due_at < nowIso));
  // Agrupa pelo dia no fuso local (cortar o ISO em UTC errava o dia das tarefas depois das 21h).
  const groups = groupBy(upcoming, (t) => format(new Date(t.due_at), "yyyy-MM-dd"));

  const TaskRow = ({ t }: { t: Task }) => {
    const Icon = KIND_ICON[t.kind];
    const late = t.status === "pending" && t.due_at < nowIso;
    return (
      <div className="group flex items-center gap-3 border-b border-border/60 px-4 py-2.5 hover:bg-surface-elevated/50 md:px-6">
        <Checkbox checked={t.status === "done"} onCheckedChange={(v) => toggle.mutate({ id: t.id, done: v === true })} aria-label="Concluir tarefa" />
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className={cn("truncate text-[13px] font-medium", t.status === "done" && "text-muted-foreground line-through")}>{t.title}</div>
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            {t.contact_id && (
              <Link to={`/app/contacts/${t.contact_id}`} className="hover:text-foreground hover:underline">
                {contactName.get(t.contact_id) ?? "Contato"}
              </Link>
            )}
            {t.description && <span className="hidden truncate md:inline">· {t.description}</span>}
          </div>
        </div>
        <PriorityBadge priority={t.priority} compact />
        <span className={cn("num w-28 shrink-0 text-right text-xs", late ? "font-medium text-danger" : "text-muted-foreground")}>{late ? relative(t.due_at) : timeOnly(t.due_at)}</span>
        <UserAvatar name={names.get(t.assigned_user_id) ?? "?"} size="xs" />
      </div>
    );
  };

  return (
    <ScrollPage>
      <PageHeader
        title="Tarefas"
        description="Atividades da equipe vinculadas a contatos e oportunidades"
        actions={
          <Button size="sm" onClick={() => setParams({ new: "1" })}>
            <ListPlus /> Nova tarefa
          </Button>
        }
      >
        <div className="inline-flex flex-wrap rounded-sm bg-surface-elevated p-0.5">
          {FILTERS.map((f) => (
            <button key={f.key} onClick={() => setFilter(f.key)} className={cn("h-7 rounded-[6px] px-2.5 text-xs font-medium text-muted-foreground", filter === f.key && "bg-surface text-foreground shadow-soft")}>
              {f.label}
            </button>
          ))}
        </div>
      </PageHeader>
      {tasks.isError ? (
        <ErrorState error={tasks.error} onRetry={() => tasks.refetch()} />
      ) : tasks.isLoading ? (
        <LoadingSkeleton rows={8} className="p-4" />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={filter === "team" ? Users : CheckSquare}
          title="Nenhuma tarefa"
          description={
            { done: "Nenhuma tarefa concluída ainda.", overdue: "Nenhuma tarefa vencida.", team: "Nenhuma tarefa pendente de outros membros da equipe.", today: "Nada para hoje.", next: "Nada nos próximos dias." }[filter as string] ??
            "Tudo em dia por aqui."
          }
        />
      ) : (
        <div className="pb-6">
          {overdue.length > 0 && (
            <section>
              <h3 className="sticky top-0 z-[1] border-b border-border bg-danger/[0.06] px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-danger backdrop-blur md:px-6">Vencidas · {overdue.length}</h3>
              {overdue.map((t) => (
                <TaskRow key={t.id} t={t} />
              ))}
            </section>
          )}
          {Object.entries(groups)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([day, list]) => (
              <section key={day}>
                <h3 className="sticky top-0 z-[1] border-b border-border bg-background/90 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground backdrop-blur md:px-6">
                  {isTomorrow(new Date(list[0]!.due_at)) ? "Amanhã" : dayLabel(list[0]!.due_at)} · {list.length}
                </h3>
                {list.map((t) => (
                  <TaskRow key={t.id} t={t} />
                ))}
              </section>
            ))}
        </div>
      )}
      <TaskDialog open={params.get("new") === "1"} onOpenChange={(v) => !v && setParams({})} />
    </ScrollPage>
  );
}
