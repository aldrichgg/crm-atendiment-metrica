import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams, Navigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { GripVertical, Plus, Search, Settings2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/app/session";
import { repo } from "@/services";
import { errorMessage, qk, useAction, usePipelines, useStages, useTags, useTasks, useTeam } from "@/hooks/queries";
import { PageHeader } from "@/components/common/Cards";
import { ErrorState, LoadingSkeleton } from "@/components/common/States";
import { PermissionGuard } from "@/components/common/Guards";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/primitives";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { int, money } from "@/lib/format";
import { uid } from "@/lib/utils";
import type { Stage } from "@/types/domain";
import { PipelineBoard, type MoveRequest } from "./PipelineBoard";
import { OpportunityDrawer, LOST_REASONS } from "./OpportunityDrawer";
import type { OppView } from "./LeadCard";

function LostReasonDialog({ open, onCancel, onConfirm }: { open: boolean; onCancel: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState(LOST_REASONS[0]!);
  const [other, setOther] = useState("");
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onCancel()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Motivo da perda</DialogTitle>
          <DialogDescription>Registrar o motivo ajuda a entender o funil e alimenta os relatórios.</DialogDescription>
        </DialogHeader>
        <Select value={reason} onValueChange={setReason}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LOST_REASONS.map((r) => (
              <SelectItem key={r} value={r}>
                {r}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {reason === "Outro" && <Input placeholder="Descreva o motivo" value={other} onChange={(e) => setOther(e.target.value)} />}
        <DialogFooter>
          <Button variant="secondary" onClick={onCancel}>
            Cancelar
          </Button>
          <Button variant="danger" disabled={reason === "Outro" && !other.trim()} onClick={() => onConfirm(reason === "Outro" ? other.trim() : reason)}>
            Marcar como perdido
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StageSettingsDialog({ open, onOpenChange, pipelineId, stages }: { open: boolean; onOpenChange: (v: boolean) => void; pipelineId: string; stages: Stage[] }) {
  const { ctx } = useSession();
  const [draft, setDraft] = useState(stages);
  useEffect(() => {
    if (open) setDraft(stages);
  }, [open, stages]);
  const save = useAction(() => repo.saveStages(ctx, pipelineId, draft), { success: "Etapas atualizadas.", invalidate: [["stages", ctx.orgId], ["opportunities", ctx.orgId]], onSuccess: () => onOpenChange(false) });
  const move = (i: number, dir: -1 | 1) => setDraft((d) => {
    const n = [...d];
    const j = i + dir;
    if (j < 0 || j >= n.length) return d;
    [n[i], n[j]] = [n[j]!, n[i]!];
    return n;
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Configurar etapas</DialogTitle>
          <DialogDescription>Renomeie, altere cores, reordene ou crie etapas. Automações por etapa são executadas automaticamente (gatilho "Mudança de etapa").</DialogDescription>
        </DialogHeader>
        <div className="max-h-[50vh] space-y-1.5 overflow-y-auto">
          {draft.map((s, i) => (
            <div key={s.id} className="flex items-center gap-2 rounded-sm border border-border bg-surface p-1.5">
              <div className="flex flex-col">
                <button className="text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Subir">
                  <GripVertical className="h-3.5 w-3.5 rotate-90" />
                </button>
              </div>
              <input type="color" value={s.color} onChange={(e) => setDraft((d) => d.map((x) => (x.id === s.id ? { ...x, color: e.target.value } : x)))} className="h-7 w-7 cursor-pointer rounded border-0 bg-transparent" aria-label="Cor" />
              <Input value={s.name} onChange={(e) => setDraft((d) => d.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)))} className="h-8" />
              <Select value={s.kind} onValueChange={(v) => setDraft((d) => d.map((x) => (x.id === s.id ? { ...x, kind: v as Stage["kind"] } : x)))}>
                <SelectTrigger className="h-8 w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="open">Aberta</SelectItem>
                  <SelectItem value="won">Ganho</SelectItem>
                  <SelectItem value="lost">Perda</SelectItem>
                </SelectContent>
              </Select>
              <Button size="icon-xs" variant="ghost" onClick={() => move(i, 1)} disabled={i === draft.length - 1} aria-label="Descer">
                <GripVertical className="-rotate-90" />
              </Button>
              <Button size="icon-xs" variant="ghost" onClick={() => setDraft((d) => d.filter((x) => x.id !== s.id))} aria-label="Remover">
                <Trash2 />
              </Button>
            </div>
          ))}
        </div>
        <Button variant="secondary" size="sm" onClick={() => setDraft((d) => [...d, { id: uid(), name: "Nova etapa", color: "#7424E7", position: d.length, kind: "open", organization_id: ctx.orgId, pipeline_id: pipelineId }])}>
          <Plus /> Adicionar etapa
        </Button>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate(undefined)} disabled={draft.some((s) => !s.name.trim())}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NewLeadDialog({ open, onOpenChange, pipelineId, stages }: { open: boolean; onOpenChange: (v: boolean) => void; pipelineId: string; stages: Stage[] }) {
  const { ctx } = useSession();
  const [form, setForm] = useState({ name: "", phone: "", title: "", value: "", stage: "" });
  useEffect(() => {
    if (open) setForm({ name: "", phone: "", title: "", value: "", stage: stages[0]?.id ?? "" });
  }, [open, stages]);
  const create = useAction(
    async () => {
      const contact = await repo.createContact(ctx, { name: form.name.trim(), phone: form.phone, email: null, company: null, source: "Manual", tag_ids: [] });
      return repo.createOpportunity(ctx, { contact_id: contact.id, pipeline_id: pipelineId, stage_id: form.stage, title: form.title.trim() || "Nova oportunidade", estimated_value: Number(form.value) || 0 });
    },
    { success: "Lead criado.", invalidate: [["opportunities", ctx.orgId], ["contacts", ctx.orgId]], onSuccess: () => onOpenChange(false) },
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Novo lead</DialogTitle>
          <DialogDescription>Cria o contato e a oportunidade. Números duplicados são bloqueados.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2 space-y-1">
            <Label>Nome</Label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
          </div>
          <div className="space-y-1">
            <Label>WhatsApp</Label>
            <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="(12) 99999-9999" />
          </div>
          <div className="space-y-1">
            <Label>Valor estimado</Label>
            <Input type="number" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder="0" />
          </div>
          <div className="space-y-1">
            <Label>Oportunidade</Label>
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Ex.: Plano completo" />
          </div>
          <div className="space-y-1">
            <Label>Etapa</Label>
            <Select value={form.stage} onValueChange={(v) => setForm({ ...form, stage: v })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {stages.filter((s) => s.kind === "open").map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button loading={create.isPending} disabled={form.name.trim().length < 2 || form.phone.replace(/\D/g, "").length < 10} onClick={() => create.mutate(undefined)}>
            Criar lead
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PipelinePage() {
  const { ctx } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { pipelineId: routeId } = useParams();
  const [params, setParams] = useSearchParams();
  const pipelines = usePipelines();
  const pipelineId = routeId ?? pipelines.data?.find((p) => p.is_default)?.id;
  const stages = useStages(pipelineId);
  const opps = useQuery({ queryKey: qk.opportunities(ctx.orgId, pipelineId ?? ""), queryFn: () => repo.listOpportunities(ctx, pipelineId!), enabled: !!pipelineId });
  const tags = useTags();
  const team = useTeam();
  const tasks = useTasks();
  const [search, setSearch] = useState("");
  const [assignee, setAssignee] = useState("all");
  const [settings, setSettings] = useState(false);
  const [newLead, setNewLead] = useState(false);
  const [lostPrompt, setLostPrompt] = useState<MoveRequest | null>(null);
  const openId = params.get("opportunity");

  const tagsById = useMemo(() => new Map((tags.data ?? []).map((t) => [t.id, t])), [tags.data]);
  const names = useMemo(() => new Map((team.data ?? []).map((m) => [m.user_id, m.profile.full_name])), [team.data]);
  const nextTaskByContact = useMemo(() => {
    const m = new Map<string, NonNullable<typeof tasks.data>[number]>();
    (tasks.data ?? []).filter((t) => t.status === "pending" && t.contact_id).forEach((t) => {
      const cur = m.get(t.contact_id!);
      if (!cur || t.due_at < cur.due_at) m.set(t.contact_id!, t);
    });
    return m;
  }, [tasks.data]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (opps.data ?? []).filter(
      (o) => (!s || o.contact.name.toLowerCase().includes(s) || o.title.toLowerCase().includes(s) || o.contact.phone.includes(s.replace(/\D/g, "") || "§")) && (assignee === "all" || o.assigned_user_id === assignee),
    );
  }, [opps.data, search, assignee]);

  const totals = useMemo(() => {
    const open = filtered.filter((o) => o.status === "open");
    return { count: open.length, value: open.reduce((a, o) => a + o.estimated_value, 0), won: filtered.filter((o) => o.status === "won").length };
  }, [filtered]);

  const persistMove = async (req: MoveRequest, lostReason?: string) => {
    try {
      await repo.moveOpportunity(ctx, req.id, req.toStage, req.position, lostReason ? { lost_reason: lostReason } : undefined);
      const st = stages.data?.find((s) => s.id === req.toStage);
      if (req.fromStage !== req.toStage) toast.success(st?.kind === "won" ? "Conversão registrada." : `Movido para ${st?.name}.`);
    } catch (e) {
      req.rollback();
      toast.error(errorMessage(e), { description: "O card voltou para a posição original." });
    } finally {
      void qc.invalidateQueries({ queryKey: ["opportunities", ctx.orgId] });
      void qc.invalidateQueries({ queryKey: ["dashboard", ctx.orgId] });
    }
  };

  const onMove = (req: MoveRequest) => {
    const st = stages.data?.find((s) => s.id === req.toStage);
    if (st?.kind === "lost" && req.fromStage !== req.toStage) setLostPrompt(req);
    else void persistMove(req);
  };

  const openOpp: OppView | null = (openId && opps.data?.find((o) => o.id === openId)) || null;

  if (pipelines.isError) return <ErrorState error={pipelines.error} onRetry={() => pipelines.refetch()} />;
  // Link com funil inexistente (ou ID inválido): volta ao funil padrão em vez de mostrar quadro vazio.
  if (routeId && pipelines.data && !pipelines.data.some((p) => p.id === routeId)) return <Navigate to="/app/crm" replace />;

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="CRM / Pipeline"
        description={
          <span className="num">
            {int(totals.count)} oportunidades abertas · {money(totals.value)} em pipeline · {int(totals.won)} conversões
          </span>
        }
        actions={
          <>
            <Select value={pipelineId} onValueChange={(v) => navigate(`/app/crm/${v}`)}>
              <SelectTrigger className="h-8 w-40">
                <SelectValue placeholder="Pipeline" />
              </SelectTrigger>
              <SelectContent>
                {pipelines.data?.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <PermissionGuard permission="crm.configure">
              <Button size="sm" variant="secondary" onClick={() => setSettings(true)}>
                <Settings2 /> Etapas
              </Button>
            </PermissionGuard>
            <PermissionGuard permission="crm.edit">
              <Button size="sm" onClick={() => setNewLead(true)}>
                <Plus /> Novo lead
              </Button>
            </PermissionGuard>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full max-w-xs">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Pesquisar leads" className="h-8 pl-8" />
          </div>
          <Select value={assignee} onValueChange={setAssignee}>
            <SelectTrigger className="h-8 w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os responsáveis</SelectItem>
              {team.data?.map((m) => (
                <SelectItem key={m.user_id} value={m.user_id}>
                  {m.profile.full_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="ml-auto hidden text-xs text-muted-foreground md:block">Arraste os cards para mover entre etapas · clique para ver detalhes</span>
        </div>
      </PageHeader>
      <div className="min-h-0 flex-1">
        {!stages.data || !opps.data ? (
          <LoadingSkeleton variant="cards" rows={4} className="p-6" />
        ) : (
          <PipelineBoard stages={stages.data} opps={filtered} tagsById={tagsById} names={names} nextTaskByContact={nextTaskByContact} onOpen={(id) => setParams({ opportunity: id })} onMove={onMove} />
        )}
      </div>

      <OpportunityDrawer
        opp={openOpp}
        stages={stages.data ?? []}
        onClose={() => setParams({})}
        onMoveStage={(stageId) => {
          if (!openOpp || stageId === openOpp.stage_id) return;
          onMove({ id: openOpp.id, fromStage: openOpp.stage_id, toStage: stageId, position: 0, rollback: () => undefined });
        }}
      />
      <LostReasonDialog
        open={!!lostPrompt}
        onCancel={() => {
          lostPrompt?.rollback();
          setLostPrompt(null);
        }}
        onConfirm={(reason) => {
          const req = lostPrompt!;
          setLostPrompt(null);
          void persistMove(req, reason);
        }}
      />
      {pipelineId && stages.data && <StageSettingsDialog open={settings} onOpenChange={setSettings} pipelineId={pipelineId} stages={stages.data} />}
      {pipelineId && stages.data && <NewLeadDialog open={newLead} onOpenChange={setNewLead} pipelineId={pipelineId} stages={stages.data} />}
    </div>
  );
}
