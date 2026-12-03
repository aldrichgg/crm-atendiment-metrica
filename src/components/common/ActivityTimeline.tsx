import { ArrowRightLeft, Bot, CheckCircle2, Clock, FileText, GitBranch, ListTodo, RotateCcw, Trophy, UserCheck, UserPlus, Pencil, Send } from "lucide-react";
import type { Activity } from "@/types/domain";
import { relative } from "@/lib/format";
import { EmptyState } from "./States";

const ICON: Record<Activity["type"], typeof Bot> = {
  stage_changed: GitBranch,
  takeover: UserCheck,
  release_ai: Bot,
  transfer: ArrowRightLeft,
  assigned: UserCheck,
  note_added: FileText,
  task_created: ListTodo,
  conversation_closed: CheckCircle2,
  conversation_reopened: RotateCcw,
  contact_created: UserPlus,
  contact_updated: Pencil,
  followup_scheduled: Clock,
  specialist_forwarded: Send,
  conversion: Trophy,
};

export function ActivityTimeline({ items }: { items: Activity[] }) {
  if (!items.length) return <EmptyState compact icon={Clock} title="Sem atividades" description="As ações registradas aparecerão aqui." />;
  return (
    <ol className="relative space-y-3 pl-1">
      {items.map((a, i) => {
        const Icon = ICON[a.type] ?? Clock;
        return (
          <li key={a.id} className="relative flex gap-3">
            {i < items.length - 1 && <span className="absolute left-[11px] top-6 h-[calc(100%-4px)] w-px bg-border" />}
            <span className={`z-[1] mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border ${a.type === "conversion" ? "bg-success/15 text-success" : "bg-surface-elevated text-muted-foreground"}`}>
              <Icon className="h-3 w-3" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] leading-snug">{a.description}</p>
              <p className="text-[11px] text-muted-foreground">
                {a.actor_name} · {relative(a.created_at)}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
