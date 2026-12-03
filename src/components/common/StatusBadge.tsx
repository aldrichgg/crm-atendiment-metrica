import { AlertTriangle, ArrowDown, ArrowUp, Bot, ChevronsUp, Minus, Sparkles, User, UserX } from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import type { ConversationStatus, FollowupStatus, HandlingMode, IntegrationStatus, Priority, Tag } from "@/types/domain";

export const PRIORITY_META: Record<Priority, { label: string; variant: BadgeProps["variant"]; icon: typeof ArrowUp }> = {
  urgent: { label: "Urgente", variant: "danger", icon: ChevronsUp },
  high: { label: "Alta", variant: "warning", icon: ArrowUp },
  normal: { label: "Normal", variant: "default", icon: Minus },
  low: { label: "Baixa", variant: "outline", icon: ArrowDown },
};

export function PriorityBadge({ priority, compact }: { priority: Priority; compact?: boolean }) {
  const m = PRIORITY_META[priority];
  if (compact && priority === "normal") return null;
  return (
    <Badge variant={m.variant}>
      <m.icon />
      {!compact && m.label}
    </Badge>
  );
}

export function PriorityIcon({ priority, className }: { priority: Priority; className?: string }) {
  const m = PRIORITY_META[priority];
  const color = priority === "urgent" ? "text-danger" : priority === "high" ? "text-warning" : "text-muted-foreground";
  return <m.icon className={cn("h-3.5 w-3.5", color, className)} aria-label={`Prioridade ${m.label}`} />;
}

export const CONVERSATION_STATUS: Record<ConversationStatus, { label: string; variant: BadgeProps["variant"] }> = {
  open: { label: "Aberta", variant: "primary" },
  waiting: { label: "Aguardando", variant: "warning" },
  resolved: { label: "Finalizada", variant: "success" },
};

export function ConversationStatusBadge({ status }: { status: ConversationStatus }) {
  const m = CONVERSATION_STATUS[status];
  return <Badge variant={m.variant}>{m.label}</Badge>;
}

export function HandlingBadge({ mode, assigneeName }: { mode: HandlingMode; assigneeName?: string }) {
  if (mode === "ai")
    return (
      <Badge variant="ai">
        <Sparkles />
        IA ativa
      </Badge>
    );
  if (mode === "human")
    return (
      <Badge variant="accent">
        <User />
        {assigneeName ?? "Humano"}
      </Badge>
    );
  return (
    <Badge variant="warning">
      <UserX />
      Não atribuída
    </Badge>
  );
}

export function AiStatusDot({ enabled }: { enabled: boolean }) {
  return enabled ? (
    <Badge variant="primary">
      <Bot />
      IA ligada
    </Badge>
  ) : (
    <Badge variant="outline">
      <Bot />
      IA pausada
    </Badge>
  );
}

export const FOLLOWUP_STATUS: Record<FollowupStatus, { label: string; variant: BadgeProps["variant"] }> = {
  pending: { label: "Pendente", variant: "warning" },
  scheduled: { label: "Agendado", variant: "primary" },
  running: { label: "Em execução", variant: "accent" },
  done: { label: "Concluído", variant: "success" },
  paused: { label: "Pausado", variant: "default" },
  cancelled: { label: "Cancelado", variant: "outline" },
  failed: { label: "Falhou", variant: "danger" },
};

export function FollowupStatusBadge({ status }: { status: FollowupStatus }) {
  const m = FOLLOWUP_STATUS[status];
  return <Badge variant={m.variant}>{m.label}</Badge>;
}

export const INTEGRATION_STATUS: Record<IntegrationStatus, { label: string; variant: BadgeProps["variant"]; dot: string }> = {
  connected: { label: "Conectado", variant: "success", dot: "bg-success" },
  disconnected: { label: "Desconectado", variant: "outline", dot: "bg-muted-foreground/60" },
  pending_setup: { label: "Aguardando configuração", variant: "warning", dot: "bg-warning" },
  error: { label: "Erro", variant: "danger", dot: "bg-danger" },
  not_verified: { label: "Não verificado", variant: "default", dot: "bg-muted-foreground/60" },
};

export function IntegrationStatusBadge({ status }: { status: IntegrationStatus }) {
  const m = INTEGRATION_STATUS[status];
  return (
    <Badge variant={m.variant}>
      <span className={cn("h-1.5 w-1.5 rounded-full", m.dot)} />
      {m.label}
    </Badge>
  );
}

export function TagPill({ tag, className }: { tag: Pick<Tag, "name" | "color">; className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-[6px] border px-1.5 py-px text-[11px] font-medium leading-4", className)}
      style={{ borderColor: `${tag.color}40`, backgroundColor: `${tag.color}14`, color: tag.color }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tag.color }} />
      {tag.name}
    </span>
  );
}

export function WarningInline({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-sm border border-warning/25 bg-warning/10 px-3 py-2 text-xs text-warning">
      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
      <div>{children}</div>
    </div>
  );
}
