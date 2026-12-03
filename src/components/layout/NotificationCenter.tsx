import { Bell, CheckCheck, AlertTriangle, MessageSquare, UserPlus, Sparkles, Clock, Trophy, WifiOff, ArrowRightLeft, UserCheck, ListTodo, Workflow } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useSession } from "@/app/session";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { useAction, useNotifications, qk } from "@/hooks/queries";
import { repo } from "@/services";
import { relative } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AppNotification } from "@/types/domain";
import { EmptyState } from "@/components/common/States";

const ICON: Record<AppNotification["type"], typeof Bell> = {
  new_message: MessageSquare,
  new_lead: UserPlus,
  assigned: UserCheck,
  transferred: ArrowRightLeft,
  qualified: Sparkles,
  followup_due: Clock,
  task_overdue: ListTodo,
  message_failed: AlertTriangle,
  instance_disconnected: WifiOff,
  conversion: Trophy,
  automation_failed: Workflow,
};
const DANGER = new Set<AppNotification["type"]>(["message_failed", "instance_disconnected", "automation_failed", "task_overdue"]);

export function NotificationCenter() {
  const { ctx } = useSession();
  const navigate = useNavigate();
  const { data = [] } = useNotifications();
  const unread = data.filter((n) => !n.read).length;
  const markAll = useAction(() => repo.markNotificationsRead(ctx, "all"), { invalidate: [qk.notifications(ctx.orgId)] });
  const markOne = useAction((id: string) => repo.markNotificationsRead(ctx, [id]), { invalidate: [qk.notifications(ctx.orgId)] });

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="relative" aria-label={`Notificações${unread ? ` (${unread} não lidas)` : ""}`}>
          <Bell />
          {unread > 0 && <span className="num absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[9px] font-bold text-white">{unread > 9 ? "9+" : unread}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[360px] p-0">
        <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
          <span className="text-[13px] font-semibold">Notificações</span>
          <Button variant="subtle" size="xs" disabled={!unread} onClick={() => markAll.mutate(undefined)}>
            <CheckCheck /> Marcar todas como lidas
          </Button>
        </div>
        <div className="max-h-[420px] overflow-y-auto">
          {data.length === 0 ? (
            <EmptyState compact icon={Bell} title="Tudo em dia" description="Nenhuma notificação por enquanto." />
          ) : (
            data.map((n) => {
              const Icon = ICON[n.type] ?? Bell;
              return (
                <button
                  key={n.id}
                  onClick={() => {
                    if (!n.read) markOne.mutate(n.id);
                    if (n.link) navigate(n.link);
                  }}
                  className={cn("flex w-full gap-3 border-b border-border/60 px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-surface-elevated", !n.read && "bg-selected/50")}
                >
                  <span className={cn("mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full", DANGER.has(n.type) ? "bg-danger/10 text-danger" : "bg-primary/10 text-primary dark:text-[#b48af7]")}>
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium">{n.title}</span>
                      {!n.read && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />}
                    </span>
                    <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>
                    <span className="text-[11px] text-muted-foreground/80">{relative(n.created_at)}</span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
