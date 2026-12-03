import { useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { Stage, Tag, Task } from "@/types/domain";
import { moneyCompact } from "@/lib/format";
import { cn } from "@/lib/utils";
import { LeadCard, LeadCardBody, type OppView } from "./LeadCard";

type Columns = Record<string, string[]>;

function buildColumns(stages: Stage[], opps: OppView[]): Columns {
  const cols: Columns = Object.fromEntries(stages.map((s) => [s.id, []]));
  [...opps].sort((a, b) => a.position - b.position).forEach((o) => cols[o.stage_id]?.push(o.id));
  return cols;
}

function PipelineColumn({
  stage,
  ids,
  byId,
  children,
}: {
  stage: Stage;
  ids: string[];
  byId: Map<string, OppView>;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${stage.id}`, data: { type: "column", stageId: stage.id } });
  const total = ids.reduce((a, id) => a + (byId.get(id)?.estimated_value ?? 0), 0);
  return (
    <section className="flex h-full w-[284px] shrink-0 flex-col rounded-md bg-surface-elevated/40" aria-label={stage.name}>
      <header className="flex items-center gap-2 px-2.5 pb-2 pt-2.5">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: stage.color }} />
        <h3 className="truncate text-[13px] font-semibold">{stage.name}</h3>
        <span className="num rounded-full bg-surface px-1.5 text-[11px] text-muted-foreground">{ids.length}</span>
        <span className="num ml-auto text-[11px] text-muted-foreground">{moneyCompact(total)}</span>
      </header>
      <div className="mx-2.5 mb-2 h-0.5 rounded-full" style={{ background: `${stage.color}55` }} />
      <div ref={setNodeRef} className={cn("min-h-[80px] flex-1 space-y-2 overflow-y-auto rounded-sm px-2 pb-2 transition-colors", isOver && "bg-selected")}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {children}
        </SortableContext>
        {ids.length === 0 && <div className="flex h-20 items-center justify-center rounded-sm border border-dashed border-border text-[11px] text-muted-foreground">Arraste leads para cá</div>}
      </div>
    </section>
  );
}

export interface MoveRequest {
  id: string;
  fromStage: string;
  toStage: string;
  position: number;
  /** Restaura o estado anterior do quadro (falha ou cancelamento). */
  rollback: () => void;
}

export function PipelineBoard({
  stages,
  opps,
  tagsById,
  names,
  nextTaskByContact,
  onOpen,
  onMove,
}: {
  stages: Stage[];
  opps: OppView[];
  tagsById: Map<string, Tag>;
  names: Map<string, string>;
  nextTaskByContact: Map<string, Task>;
  onOpen: (id: string) => void;
  onMove: (req: MoveRequest) => void;
}) {
  const byId = useMemo(() => new Map(opps.map((o) => [o.id, o])), [opps]);
  const [cols, setCols] = useState<Columns>(() => buildColumns(stages, opps));
  const [activeId, setActiveId] = useState<string | null>(null);
  const snapshot = useRef<Columns | null>(null);
  const origin = useRef<string | null>(null);

  // Sincroniza com o servidor quando não há arraste em andamento.
  useEffect(() => {
    if (!activeId) setCols(buildColumns(stages, opps));
  }, [stages, opps, activeId]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const findStage = (id: string) => (id.startsWith("col:") ? id.slice(4) : Object.keys(cols).find((k) => cols[k]!.includes(id)));

  const onDragStart = (e: DragStartEvent) => {
    const id = String(e.active.id);
    snapshot.current = structuredClone(cols);
    origin.current = findStage(id) ?? null;
    setActiveId(id);
  };

  const onDragOver = (e: DragOverEvent) => {
    const { active, over } = e;
    if (!over) return;
    const from = findStage(String(active.id));
    const to = findStage(String(over.id));
    if (!from || !to || from === to) return;
    setCols((prev) => {
      const src = prev[from]!.filter((x) => x !== active.id);
      const dst = [...prev[to]!];
      const overIdx = dst.indexOf(String(over.id));
      dst.splice(overIdx >= 0 ? overIdx : dst.length, 0, String(active.id));
      return { ...prev, [from]: src, [to]: dst };
    });
  };

  const onDragEnd = (e: DragEndEvent) => {
    const id = String(e.active.id);
    const over = e.over ? String(e.over.id) : null;
    const snap = snapshot.current;
    const fromStage = origin.current;
    setActiveId(null);
    if (!over || !snap || !fromStage) {
      if (snap) setCols(snap);
      return;
    }
    const to = findStage(id)!;
    let next = cols;
    const list = [...cols[to]!];
    const oldIdx = list.indexOf(id);
    const overIdx = list.indexOf(over);
    if (overIdx >= 0 && oldIdx !== overIdx) {
      list.splice(oldIdx, 1);
      list.splice(overIdx, 0, id);
      next = { ...cols, [to]: list };
      setCols(next);
    }
    const position = next[to]!.indexOf(id);
    if (to === fromStage && JSON.stringify(snap[to]) === JSON.stringify(next[to])) return;
    onMove({ id, fromStage, toStage: to, position, rollback: () => setCols(snap) });
  };

  const active = activeId ? byId.get(activeId) : null;

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => { if (snapshot.current) setCols(snapshot.current); setActiveId(null); }}>
      <div className="flex h-full gap-3 overflow-x-auto px-4 pb-4 pt-3 md:px-6">
        {stages.map((s) => (
          <PipelineColumn key={s.id} stage={s} ids={cols[s.id] ?? []} byId={byId}>
            {(cols[s.id] ?? []).map((id) => {
              const o = byId.get(id);
              if (!o) return null;
              return <LeadCard key={id} o={o} tagsById={tagsById} assignee={o.assigned_user_id ? names.get(o.assigned_user_id) : undefined} nextTask={nextTaskByContact.get(o.contact_id)} onOpen={onOpen} />;
            })}
          </PipelineColumn>
        ))}
      </div>
      <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0, 0, 1)" }}>
        {active && <LeadCardBody o={active} tagsById={tagsById} assignee={active.assigned_user_id ? names.get(active.assigned_user_id) : undefined} overlay />}
      </DragOverlay>
    </DndContext>
  );
}
