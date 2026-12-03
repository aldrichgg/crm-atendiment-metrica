import type { LucideIcon } from "lucide-react";
import { Info } from "lucide-react";
import { Tooltip } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-md border border-border bg-surface", className)} {...props} />;
}

export function MetricCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
  definition,
  footer,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: LucideIcon;
  tone?: "default" | "primary" | "accent" | "success" | "warning" | "danger";
  definition?: string;
  footer?: React.ReactNode;
}) {
  const toneCls = {
    default: "text-muted-foreground bg-surface-elevated",
    primary: "text-primary dark:text-[#b48af7] bg-primary/10",
    accent: "text-accent bg-accent/10",
    success: "text-success bg-success/10",
    warning: "text-warning bg-warning/10",
    danger: "text-danger bg-danger/10",
  }[tone];
  return (
    <Card className="flex flex-col gap-2 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
          {label}
          {definition && (
            <Tooltip content={definition}>
              <Info className="h-3 w-3 cursor-help opacity-60" />
            </Tooltip>
          )}
        </span>
        {Icon && (
          <span className={cn("flex h-6 w-6 items-center justify-center rounded-[6px]", toneCls)}>
            <Icon className="h-3.5 w-3.5" />
          </span>
        )}
      </div>
      <div className="num text-[22px] font-semibold leading-none tracking-tight">{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground">{hint}</div>}
      {footer}
    </Card>
  );
}

export function ChartCard({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <Card className={cn("flex flex-col", className)}>
      <div className="flex items-start justify-between gap-3 px-4 pb-1 pt-3.5">
        <div>
          <h3 className="text-[13px] font-semibold">{title}</h3>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        {actions}
      </div>
      <div className={cn("min-h-0 flex-1 px-2 pb-3", bodyClassName)}>{children}</div>
    </Card>
  );
}

export function PageHeader({ title, description, actions, children }: { title: string; description?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-b border-border px-4 py-3.5 md:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold tracking-tight">{title}</h1>
          {description && <p className="text-[13px] text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", className)}>
      <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
      <div className="min-w-0 text-[13px]">{children}</div>
    </div>
  );
}

export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{children}</h4>
      {action}
    </div>
  );
}
