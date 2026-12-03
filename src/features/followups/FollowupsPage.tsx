import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Bot, CalendarClock, CheckCircle2, History, MoreHorizontal, Pause, Play, Plus, Repeat2, Search, User, Workflow, XCircle } from "lucide-react";
import { useSession } from "@/app/session";
import { repo } from "@/services";
import { qk, useAction, useFollowups, useTeam } from "@/hooks/queries";
import { PageHeader } from "@/components/common/Cards";
import { DataTable, type Column } from "@/components/common/DataTable";
import { EmptyState, ErrorState } from "@/components/common/States";
import { FOLLOWUP_STATUS, FollowupStatusBadge, WarningInline } from "@/components/common/StatusBadge";
import { UserAvatar } from "@/components/common/UserAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/primitives";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FollowupDialog } from "@/features/shared/dialogs";
import { ContactPicker } from "@/features/shared/ContactPicker";
import { dateTime, relative } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import type { Contact, Followup, FollowupStatus } from "@/types/domain";
import { format } from "date-fns";

const TYPE_META = {
  manual: { label: "Manual", icon: User },
  automated: { label: "Automatizado", icon: Workflow },
  ai: { label: "IA", icon: Bot },
} as const;

const FILTERS: { key: "active" | FollowupStatus | "all"; label: string }[] = [
  { key: "active", label: "Ativos" },
  { key: "pending", label: "Pendentes" },
  { key: "scheduled", label: "Agendados" },
  { key: "paused", label: "Pausados" },
  { key: "failed", label: "Falhas" },
  { key: "done", label: "Concluídos" },
  { key: "all", label: "Todos" },
];

export function FollowupsPage() {
  const { ctx } = useSession();
  const [params, setParams] = useSearchParams();
  const fus = useFollowups();
  const team = useTeam();
  const contacts = useQuery({ queryKey: ["contacts", ctx.orgId, "all-mini"], queryFn: () => repo.listContacts(ctx, { page: 1, pageSize: 2000, sort: { field: "name", dir: "asc" } }) });
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("active");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Contact | null>(null);
  const [reschedule, setReschedule] = useState<Followup | null>(null);
  const [newDate, setNewDate] = useState("");
  const byId = useMemo(() => new Map((contacts.data?.items ?? []).map((c) => [c.id, c])), [contacts.data]);
  const names = useMemo(() => new Map((team.data ?? []).map((m) => [m.user_id, m.profile.full_name])), [team.data]);

  const act = useAction((a: { id: string; status?: FollowupStatus; scheduled_at?: string; assigned_user_id?: string | null }) => repo.updateFollowup(ctx, a.id, a), {
    success: "Follow-up atualizado.",
    invalidate: [qk.followups(ctx.orgId)],
  });

  const rows = useMemo(() => {
    const s = search.toLowerCase();
    return (fus.data ?? []).filter((f) => {
      const okStatus = filter === "all" ? true : filter === "active" ? ["pending", "scheduled", "running", "paused"].includes(f.status) : f.status === filter;
      const c = byId.get(f.contact_id);
      return okStatus && (!s || c?.name.toLowerCase().includes(s) || f.reason.toLowerCase().includes(s));
    });
  }, [fus.data, filter, search, byId]);

  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    (fus.data ?? []).forEach((f) => (m[f.status] = (m[f.status] ?? 0) + 1));
    return m;
  }, [fus.data]);

  const columns: Column<Followup>[] = [
    {
      key: "contact",
      header: "Cliente",
      cell: (f) => {
        const c = byId.get(f.contact_id);
        return (
          <Link to={`/app/contacts/${f.contact_id}`} className="flex items-center gap-2.5 hover:underline" onClick={(e) => e.stopPropagation()}>
            <UserAvatar name={c?.name ?? "?"} size="sm" />
            <div>
              <div className="font-medium">{c?.name ?? "—"}</div>
              <div className="num text-[11px] text-muted-foreground">{c ? formatPhone(c.phone) : ""}</div>
            </div>
          </Link>
        );
      },
    },
    {
      key: "type",
      header: "Tipo",
      cell: (f) => {
        const m = TYPE_META[f.type];
        return (
          <Badge variant={f.type === "ai" ? "primary" : "default"}>
            <m.icon /> {m.label}
          </Badge>
        );
      },
    },
    { key: "reason", header: "Motivo", cell: (f) => <span className="block max-w-[220px] truncate">{f.reason}</span> },
    { key: "message", header: "Mensagem planejada", cell: (f) => <span className="block max-w-[260px] truncate text-muted-foreground" title={f.planned_message}>{f.planned_message}</span> },
    { key: "assignee", header: "Responsável", cell: (f) => (f.assigned_user_id ? names.get(f.assigned_user_id) : <span className="text-muted-foreground">Backend (n8n)</span>) },
    { key: "last", header: "Último contato", cell: (f) => <span className="whitespace-nowrap text-muted-foreground">{relative(f.last_contact_at)}</span> },
    {
      key: "next",
      header: "Próximo contato",
      cell: (f) => <span className={cn("num whitespace-nowrap", ["pending", "scheduled"].includes(f.status) && f.scheduled_at < new Date().toISOString() && "text-danger")}>{dateTime(f.scheduled_at)}</span>,
    },
    { key: "attempts", header: "Tentativas", cell: (f) => <span className="num">{f.attempts}/{f.max_attempts}</span> },
    { key: "status", header: "Status", cell: (f) => <FollowupStatusBadge status={f.status} /> },
    {
      key: "actions",
      header: "",
      cell: (f) => (
        <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
          <Popover>
            <PopoverTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label="Histórico">
                <History />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80">
              <p className="mb-2 text-[13px] font-semibold">Histórico</p>
              <ol className="space-y-2">
                {f.history.map((h, i) => (
                  <li key={i} className="flex gap-2 text-xs">
                    <FollowupStatusBadge status={h.status} />
                    <span className="flex-1">{h.note}</span>
                    <span className="shrink-0 text-muted-foreground">{relative(h.at)}</span>
                  </li>
                ))}
              </ol>
              {f.legacy_followup_reference && <p className="mt-2 font-mono text-[10px] text-muted-foreground">ref. legada: {f.legacy_followup_reference}</p>}
            </PopoverContent>
          </Popover>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label="Ações">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={["done", "cancelled"].includes(f.status)}
                onSelect={() => {
                  setReschedule(f);
                  setNewDate(format(new Date(Math.max(Date.now() + 3600_000, Date.parse(f.scheduled_at))), "yyyy-MM-dd'T'HH:mm"));
                }}
              >
                <CalendarClock /> Reagendar
              </DropdownMenuItem>
              {f.status === "paused" ? (
                <DropdownMenuItem onSelect={() => act.mutate({ id: f.id, status: "scheduled" })}>
                  <Play /> Retomar
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem disabled={!["pending", "scheduled"].includes(f.status)} onSelect={() => act.mutate({ id: f.id, status: "paused" })}>
                  <Pause /> Pausar
                </DropdownMenuItem>
              )}
              <DropdownMenuItem disabled={["done", "cancelled"].includes(f.status)} onSelect={() => act.mutate({ id: f.id, status: "done" })}>
                <CheckCircle2 /> Concluir
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <User className="h-4 w-4 text-muted-foreground" /> Alterar responsável
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {team.data?.map((m) => (
                    <DropdownMenuItem key={m.user_id} onSelect={() => act.mutate({ id: f.id, assigned_user_id: m.user_id })}>
                      {m.profile.full_name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive disabled={["done", "cancelled"].includes(f.status)} onSelect={() => act.mutate({ id: f.id, status: "cancelled" })}>
                <XCircle /> Cancelar
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ];

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Follow-ups"
        description="Retornos comerciais manuais, automatizados e por IA"
        actions={
          <Button size="sm" onClick={() => setParams({ new: "1" })}>
            <Plus /> Novo follow-up
          </Button>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-sm bg-surface-elevated p-0.5">
            {FILTERS.map((f) => (
              <button key={f.key} onClick={() => setFilter(f.key)} className={cn("flex h-7 items-center gap-1 rounded-[6px] px-2.5 text-xs font-medium text-muted-foreground", filter === f.key && "bg-surface text-foreground shadow-soft")}>
                {f.label}
                {f.key !== "all" && f.key !== "active" && counts[f.key] ? <span className="num text-[10px] opacity-70">{counts[f.key]}</span> : null}
              </button>
            ))}
          </div>
          <div className="relative w-full max-w-xs">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cliente ou motivo" className="h-8 pl-8" />
          </div>
        </div>
        <WarningInline>
          O agendamento e o envio são executados pelo backend (n8n, estrutura CREATE_FOLLOWUP / FOLLOWUP). Follow-ups automáticos e por IA são pausados quando um atendente assume a conversa e retomados ao devolver à IA.
        </WarningInline>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {fus.isError ? (
          <ErrorState error={fus.error} onRetry={() => fus.refetch()} />
        ) : (
          <DataTable columns={columns} rows={rows} loading={fus.isLoading} empty={<EmptyState icon={Repeat2} title="Nenhum follow-up" description={`Nenhum follow-up com status "${FILTERS.find((x) => x.key === filter)?.label}".`} />} />
        )}
      </div>

      <ContactPicker open={params.get("new") === "1" && !picked} onOpenChange={(v) => !v && !picked && setParams({})} onPick={setPicked} title="Follow-up para qual contato?" />
      {picked && (
        <FollowupDialog
          open
          onOpenChange={(v) => {
            if (!v) {
              setPicked(null);
              setParams({});
            }
          }}
          contactId={picked.id}
          contactName={picked.name}
        />
      )}
      <Dialog open={!!reschedule} onOpenChange={(v) => !v && setReschedule(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Reagendar follow-up</DialogTitle>
          </DialogHeader>
          <Input type="datetime-local" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => setReschedule(null)}>
              Cancelar
            </Button>
            <Button
              disabled={!newDate || new Date(newDate).getTime() < Date.now()}
              onClick={() => {
                act.mutate({ id: reschedule!.id, scheduled_at: new Date(newDate).toISOString() });
                setReschedule(null);
              }}
            >
              Reagendar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export { FOLLOWUP_STATUS };
