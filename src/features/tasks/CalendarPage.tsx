import { useMemo, useState } from "react";
import { addDays, addMonths, addWeeks, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, isToday, startOfDay, startOfMonth, startOfWeek, subDays, subMonths, subWeeks } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarX2, ChevronLeft, ChevronRight, Plus, Repeat2 } from "lucide-react";
import { useFollowups, useTasks } from "@/hooks/queries";
import { PageHeader } from "@/components/common/Cards";
import { EmptyState } from "@/components/common/States";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
import { TaskDialog } from "@/features/shared/dialogs";
import { cn } from "@/lib/utils";
import { KIND_ICON } from "./TasksPage";

type View = "day" | "week" | "month" | "list";
interface Ev {
  id: string;
  title: string;
  at: Date;
  kind: "task" | "followup";
  done: boolean;
  icon: typeof Repeat2;
}

export function CalendarPage() {
  const tasks = useTasks();
  const fus = useFollowups();
  const [view, setView] = useState<View>("week");
  const [cursor, setCursor] = useState(new Date());
  const [newAt, setNewAt] = useState<Date | null>(null);

  const events = useMemo<Ev[]>(
    () => [
      ...(tasks.data ?? []).map((t) => ({ id: t.id, title: t.title, at: new Date(t.due_at), kind: "task" as const, done: t.status === "done", icon: KIND_ICON[t.kind] })),
      ...(fus.data ?? []).filter((f) => !["cancelled"].includes(f.status)).map((f) => ({ id: f.id, title: `Follow-up: ${f.reason}`, at: new Date(f.scheduled_at), kind: "followup" as const, done: f.status === "done", icon: Repeat2 })),
    ],
    [tasks.data, fus.data],
  );

  const days =
    view === "day"
      ? [startOfDay(cursor)]
      : view === "week"
        ? eachDayOfInterval({ start: startOfWeek(cursor, { weekStartsOn: 1 }), end: endOfWeek(cursor, { weekStartsOn: 1 }) })
        : eachDayOfInterval({ start: startOfWeek(startOfMonth(cursor), { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(cursor), { weekStartsOn: 1 }) });

  const move = (dir: 1 | -1) =>
    setCursor((c) => (view === "day" ? (dir > 0 ? addDays(c, 1) : subDays(c, 1)) : view === "month" ? (dir > 0 ? addMonths(c, 1) : subMonths(c, 1)) : dir > 0 ? addWeeks(c, 1) : subWeeks(c, 1)));

  const rawTitle = view === "day" ? format(cursor, "EEEE, d 'de' MMMM", { locale: ptBR }) : view === "month" ? format(cursor, "MMMM 'de' yyyy", { locale: ptBR }) : `${format(days[0]!, "d MMM", { locale: ptBR })} – ${format(days[days.length - 1]!, "d MMM yyyy", { locale: ptBR })}`;
  // Só a primeira letra maiúscula ("Sexta-feira, 4 de dezembro"), sem afetar o "de".
  const title = rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1);

  const EventChip = ({ e }: { e: Ev }) => (
    <div className={cn("flex items-center gap-1 truncate rounded-[6px] border-l-2 px-1.5 py-1 text-[11px]", e.kind === "followup" ? "border-accent bg-accent/10" : "border-primary bg-primary/10", e.done && "opacity-50 line-through")} title={e.title}>
      <e.icon className="h-3 w-3 shrink-0 opacity-70" />
      <span className="num shrink-0 opacity-70">{format(e.at, "HH:mm")}</span>
      <span className="truncate">{e.title}</span>
    </div>
  );

  const upcoming = events.filter((e) => e.at >= startOfDay(new Date())).sort((a, b) => +a.at - +b.at).slice(0, 60);

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Agenda"
        description={
          <span className="flex items-center gap-2">
            Tarefas, retornos e follow-ups da equipe <Badge variant="outline">Google Calendar · não conectado</Badge>
          </span>
        }
        actions={
          <Button size="sm" onClick={() => setNewAt(new Date(addDays(startOfDay(new Date()), 1).getTime() + 9 * 3600_000))}>
            <Plus /> Novo compromisso
          </Button>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <Button size="icon-sm" variant="ghost" onClick={() => move(-1)} aria-label="Anterior">
              <ChevronLeft />
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setCursor(new Date())}>
              Hoje
            </Button>
            <Button size="icon-sm" variant="ghost" onClick={() => move(1)} aria-label="Próximo">
              <ChevronRight />
            </Button>
          </div>
          <span className="text-sm font-semibold">{view !== "list" && title}</span>
          <div className="ml-auto inline-flex rounded-sm bg-surface-elevated p-0.5">
            {(["day", "week", "month", "list"] as View[]).map((v) => (
              <button key={v} onClick={() => setView(v)} className={cn("h-7 rounded-[6px] px-2.5 text-xs font-medium text-muted-foreground", view === v && "bg-surface text-foreground shadow-soft")}>
                {{ day: "Dia", week: "Semana", month: "Mês", list: "Lista" }[v]}
              </button>
            ))}
          </div>
        </div>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-auto p-4 md:p-6">
        {view === "list" ? (
          upcoming.length === 0 ? (
            <EmptyState icon={CalendarX2} title="Nada agendado" />
          ) : (
            <div className="space-y-1.5">
              {upcoming.map((e) => (
                <div key={e.id} className="flex items-center gap-3 rounded-sm border border-border bg-surface p-2.5">
                  <div className="w-24 shrink-0 text-xs capitalize text-muted-foreground">{format(e.at, "EEE dd/MM", { locale: ptBR })}</div>
                  <div className="min-w-0 flex-1">
                    <EventChip e={e} />
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <div className={cn("grid min-w-[640px] gap-px overflow-hidden rounded-md border border-border bg-border", view === "day" ? "grid-cols-1" : "grid-cols-7")}>
            {view !== "day" &&
              days.slice(0, 7).map((d) => (
                <div key={`h${d.toISOString()}`} className="bg-surface-elevated px-2 py-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  {format(d, "EEE", { locale: ptBR })}
                </div>
              ))}
            {days.map((d) => {
              const list = events.filter((e) => isSameDay(e.at, d)).sort((a, b) => +a.at - +b.at);
              const max = view === "month" ? 3 : 12;
              return (
                <button
                  key={d.toISOString()}
                  onDoubleClick={() => setNewAt(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9))}
                  className={cn("flex flex-col gap-1 bg-surface p-1.5 text-left align-top", view === "month" ? "min-h-[104px]" : "min-h-[420px]", view === "month" && !isSameMonth(d, cursor) && "bg-surface/50 opacity-60")}
                  title="Clique duas vezes para criar"
                >
                  <span className={cn("num mb-0.5 flex h-6 w-6 items-center justify-center rounded-full text-xs", isToday(d) ? "bg-primary font-semibold text-white" : "text-muted-foreground")}>{format(d, "d")}</span>
                  {list.slice(0, max).map((e) => (
                    <EventChip key={e.id} e={e} />
                  ))}
                  {list.length > max && <span className="px-1 text-[11px] text-muted-foreground">+{list.length - max} mais</span>}
                </button>
              );
            })}
          </div>
        )}
        <p className="mt-3 text-[11px] text-muted-foreground">Clique duas vezes em um dia para criar um compromisso. Lembretes são enviados automaticamente. A sincronização com o Google Calendar ainda não está implementada.</p>
      </div>
      <TaskDialog open={!!newAt} onOpenChange={(v) => !v && setNewAt(null)} defaultDue={newAt ?? undefined} />
    </div>
  );
}
