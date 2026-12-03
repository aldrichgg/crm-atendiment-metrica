import type { LucideIcon } from "lucide-react";
import { AlertOctagon, Inbox, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { GatewayError } from "@/types/api";

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
  compact,
}: {
  icon?: LucideIcon;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center text-center", compact ? "gap-2 py-8" : "gap-3 py-14", className)}>
      <div className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-surface-elevated text-muted-foreground">
        <Icon className="h-5 w-5" />
      </div>
      <div className="max-w-sm space-y-1">
        <p className="text-sm font-semibold">{title}</p>
        {description && <p className="text-[13px] text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  const ge = error instanceof GatewayError ? error : null;
  return (
    <div className={cn("flex flex-col items-center justify-center gap-3 py-12 text-center", className)}>
      <div className="flex h-10 w-10 items-center justify-center rounded-md border border-danger/30 bg-danger/10 text-danger">
        <AlertOctagon className="h-5 w-5" />
      </div>
      <div className="max-w-sm space-y-1">
        <p className="text-sm font-semibold">Não foi possível carregar</p>
        <p className="text-[13px] text-muted-foreground">{(error as Error)?.message ?? "Erro inesperado."}</p>
        {ge?.trace_id && <p className="font-mono text-[11px] text-muted-foreground">rastreio: {ge.trace_id}</p>}
      </div>
      {onRetry && (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          <RotateCw /> Tentar novamente
        </Button>
      )}
    </div>
  );
}

export function LoadingSkeleton({ rows = 6, className, variant = "list" }: { rows?: number; className?: string; variant?: "list" | "cards" | "table" }) {
  if (variant === "cards")
    return (
      <div className={cn("grid gap-3 sm:grid-cols-2 xl:grid-cols-4", className)}>
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-md" />
        ))}
      </div>
    );
  return (
    <div className={cn("space-y-2", className)}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 p-2">
          <Skeleton className="h-9 w-9 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        </div>
      ))}
    </div>
  );
}
