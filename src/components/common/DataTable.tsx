import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  sortable?: boolean;
  className?: string;
  headerClassName?: string;
}

interface Props<T extends { id: string }> {
  columns: Column<T>[];
  rows: T[];
  loading?: boolean;
  sort?: { field: string; dir: "asc" | "desc" };
  onSort?: (field: string) => void;
  selected?: Set<string>;
  onSelect?: (ids: Set<string>) => void;
  onRowClick?: (row: T) => void;
  page?: number;
  pageSize?: number;
  total?: number;
  onPage?: (p: number) => void;
  empty?: React.ReactNode;
}

export function DataTable<T extends { id: string }>({ columns, rows, loading, sort, onSort, selected, onSelect, onRowClick, page = 1, pageSize = 20, total, onPage, empty }: Props<T>) {
  const all = rows.length > 0 && rows.every((r) => selected?.has(r.id));
  const some = rows.some((r) => selected?.has(r.id));
  const pages = total ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  return (
    <div className="flex min-h-0 flex-col">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-[13px]">
          <thead className="sticky top-0 z-[1] bg-background">
            <tr className="border-b border-border text-left">
              {onSelect && (
                <th className="w-10 px-3 py-2">
                  <Checkbox
                    aria-label="Selecionar todos"
                    checked={all ? true : some ? "indeterminate" : false}
                    onCheckedChange={() => {
                      const next = new Set(selected);
                      rows.forEach((r) => (all ? next.delete(r.id) : next.add(r.id)));
                      onSelect(next);
                    }}
                  />
                </th>
              )}
              {columns.map((c) => (
                <th key={c.key} className={cn("whitespace-nowrap px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground", c.headerClassName)}>
                  {c.sortable && onSort ? (
                    <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => onSort(c.key)}>
                      {c.header}
                      {sort?.field === c.key ? sort.dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" /> : <ChevronsUpDown className="h-3 w-3 opacity-50" />}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={cn(loading && "opacity-60")}>
            {rows.map((r) => (
              <tr key={r.id} onClick={() => onRowClick?.(r)} className={cn("border-b border-border/60 transition-colors hover:bg-surface-elevated/60", onRowClick && "cursor-pointer", selected?.has(r.id) && "bg-selected")}>
                {onSelect && (
                  <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      aria-label="Selecionar"
                      checked={selected?.has(r.id)}
                      onCheckedChange={() => {
                        const next = new Set(selected);
                        if (next.has(r.id)) next.delete(r.id);
                        else next.add(r.id);
                        onSelect(next);
                      }}
                    />
                  </td>
                )}
                {columns.map((c) => (
                  <td key={c.key} className={cn("px-3 py-2 align-middle", c.className)}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && rows.length === 0 && empty}
      </div>
      {total !== undefined && onPage && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs text-muted-foreground md:px-6">
          <span className="num">
            {total === 0 ? "0" : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)}`} de {total}
          </span>
          <div className="flex items-center gap-1">
            <Button size="icon-xs" variant="ghost" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Página anterior">
              <ChevronLeft />
            </Button>
            <span className="num px-1">
              {page} / {pages}
            </span>
            <Button size="icon-xs" variant="ghost" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Próxima página">
              <ChevronRight />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
