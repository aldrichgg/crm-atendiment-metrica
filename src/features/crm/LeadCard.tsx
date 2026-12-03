import { memo } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Bot, CalendarClock, Clock, MessageCircle } from "lucide-react";
import type { Contact, Opportunity, Tag, Task } from "@/types/domain";
import { UserAvatar } from "@/components/common/UserAvatar";
import { PriorityIcon, TagPill } from "@/components/common/StatusBadge";
import { Tooltip } from "@/components/ui/primitives";
import { money, relative, since } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";

export type OppView = Opportunity & { contact: Contact };

interface Props {
  o: OppView;
  tagsById: Map<string, Tag>;
  assignee?: string;
  nextTask?: Task;
  onOpen?: (id: string) => void;
  overlay?: boolean;
}

export const LeadCardBody = memo(function LeadCardBody({ o, tagsById, assignee, nextTask, overlay }: Props) {
  const tags = o.contact.tag_ids.map((t) => tagsById.get(t)).filter(Boolean) as Tag[];
  const stale = Date.now() - Date.parse(o.stage_entered_at) > 3 * 86400_000 && o.status === "open";
  return (
    <div className={cn("rounded-md border border-border bg-surface p-2.5 shadow-soft transition-shadow", overlay ? "rotate-[1.5deg] shadow-pop ring-1 ring-primary/40" : "hover:border-primary/30")}>
      <div className="flex items-start gap-2">
        <UserAvatar name={o.contact.name} src={o.contact.avatar_url} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <span className="truncate text-[13px] font-semibold">{o.contact.name}</span>
            <PriorityIcon priority={o.contact.priority} className={o.contact.priority === "normal" || o.contact.priority === "low" ? "hidden" : ""} />
          </div>
          <div className="num truncate text-[11px] text-muted-foreground">{formatPhone(o.contact.phone)}</div>
        </div>
        {o.contact.ai_enabled ? (
          <Tooltip content="IA ativa para o contato">
            <span className="flex h-5 w-5 items-center justify-center rounded-[6px] bg-primary/10 text-primary dark:text-[#b48af7]">
              <Bot className="h-3 w-3" />
            </span>
          </Tooltip>
        ) : null}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="truncate text-xs text-muted-foreground">{o.title}</span>
        <span className="num shrink-0 text-[13px] font-semibold">{money(o.estimated_value)}</span>
      </div>
      {tags.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {tags.slice(0, 2).map((t) => (
            <TagPill key={t.id} tag={t} />
          ))}
        </div>
      )}
      {nextTask && (
        <div className={cn("mt-1.5 flex items-center gap-1 truncate text-[11px]", nextTask.due_at < new Date().toISOString() ? "text-danger" : "text-muted-foreground")}>
          <CalendarClock className="h-3 w-3 shrink-0" /> {nextTask.title} · {relative(nextTask.due_at)}
        </div>
      )}
      <div className="mt-2 flex items-center gap-2 border-t border-border/60 pt-1.5 text-[11px] text-muted-foreground">
        <span className="truncate">{o.source}</span>
        <Tooltip content={`Último contato ${relative(o.contact.last_interaction_at)}`}>
          <span className="flex items-center gap-0.5">
            <MessageCircle className="h-3 w-3" />
            {o.contact.last_interaction_at ? since(o.contact.last_interaction_at) : "—"}
          </span>
        </Tooltip>
        <Tooltip content="Tempo na etapa">
          <span className={cn("ml-auto flex items-center gap-0.5", stale && "text-warning")}>
            <Clock className="h-3 w-3" />
            {since(o.stage_entered_at)}
          </span>
        </Tooltip>
        {assignee && (
          <Tooltip content={`Responsável: ${assignee}`}>
            <span>
              <UserAvatar name={assignee} size="xs" />
            </span>
          </Tooltip>
        )}
      </div>
    </div>
  );
});

export function LeadCard(props: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: props.o.id, data: { type: "card", stageId: props.o.stage_id } });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("cursor-grab touch-none active:cursor-grabbing", isDragging && "opacity-40")}
      onClick={() => props.onOpen?.(props.o.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter") props.onOpen?.(props.o.id);
      }}
      {...attributes}
      {...listeners}
      aria-label={`${props.o.contact.name}, ${money(props.o.estimated_value)}`}
    >
      <LeadCardBody {...props} />
    </div>
  );
}
