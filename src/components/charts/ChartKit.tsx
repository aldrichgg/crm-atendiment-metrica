/**
 * Kit de gráficos sobre Recharts seguindo o padrão da Metrica IA:
 *  - série primária violeta, secundária ciano, terciária magenta (ordem fixa, validada para daltonismo);
 *  - marcas finas, cantos de 4px na ponta dos dados, linhas de 2px;
 *  - grade e eixos discretos; tooltip ao passar o mouse; legenda quando há ≥ 2 séries.
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const SERIES = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)"] as const;

export const axisProps = {
  tick: { fill: "var(--chart-axis)", fontSize: 11 },
  tickLine: false,
  axisLine: false,
} as const;

export const gridProps = { stroke: "var(--chart-grid)", vertical: false } as const;

interface TooltipEntry {
  name?: string | number;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
}

export function ChartTooltip({ active, payload, label, format }: { active?: boolean; payload?: TooltipEntry[]; label?: ReactNode; format?: (v: number) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-[140px] rounded-sm border border-border bg-surface px-2.5 py-2 text-xs shadow-pop">
      {label !== undefined && <div className="mb-1 font-medium text-foreground">{label}</div>}
      {payload.map((p) => (
        <div key={String(p.dataKey ?? p.name)} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="num ml-auto font-semibold text-foreground">{format && typeof p.value === "number" ? format(p.value) : p.value}</span>
        </div>
      ))}
    </div>
  );
}

export function Legend({ items, className }: { items: { label: string; color: string }[]; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground", className)}>
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-[3px]" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

export const hoverCursor = { fill: "var(--chart-grid)" };
