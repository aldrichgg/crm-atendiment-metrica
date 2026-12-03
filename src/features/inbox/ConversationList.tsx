import { memo, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownUp, Bot, Check, FileText, Filter, Image as ImageIcon, MessageCircle, Mic, Search, SearchX, X } from "lucide-react";
import { useSession } from "@/app/session";
import { repo, type ConversationView, type InboxFilters, type InboxTab } from "@/services";
import { qk, useDepartments, usePipelines, useStages, useTags, useTeam } from "@/hooks/queries";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label, Switch, Tooltip } from "@/components/ui/primitives";
import { UserAvatar, AgentAvatar } from "@/components/common/UserAvatar";
import { PriorityIcon, PRIORITY_META, TagPill } from "@/components/common/StatusBadge";
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/common/States";
import { listTime, since } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import type { Priority, Tag } from "@/types/domain";

const TABS: { key: InboxTab; label: string }[] = [
  { key: "all", label: "Todas" },
  { key: "mine", label: "Minhas" },
  { key: "unassigned", label: "Não atribuídas" },
  { key: "waiting", label: "Aguardando" },
  { key: "ai", label: "IA" },
  { key: "resolved", label: "Finalizadas" },
];

const SORTS: { key: NonNullable<InboxFilters["sort"]>; label: string }[] = [
  { key: "recent", label: "Mais recentes" },
  { key: "oldest", label: "Mais antigas" },
  { key: "priority", label: "Prioridade" },
  { key: "waiting", label: "Maior tempo de espera" },
];

function PreviewIcon({ text }: { text: string }) {
  if (text === "Mensagem de voz") return <Mic className="h-3 w-3 shrink-0" />;
  if (text === "Imagem") return <ImageIcon className="h-3 w-3 shrink-0" />;
  if (text.startsWith("Documento")) return <FileText className="h-3 w-3 shrink-0" />;
  return null;
}

export const ConversationItem = memo(function ConversationItem({
  c,
  active,
  tagsById,
  assigneeName,
  onSelect,
}: {
  c: ConversationView;
  active: boolean;
  tagsById: Map<string, Tag>;
  assigneeName?: string;
  onSelect: (id: string) => void;
}) {
  const waiting = c.status !== "resolved" && c.last_message_sender === "contact";
  const tags = c.contact.tag_ids.map((t) => tagsById.get(t)).filter(Boolean) as Tag[];
  return (
    <button
      onClick={() => onSelect(c.id)}
      className={cn(
        "group relative flex w-full gap-2.5 border-b border-border/60 px-3 py-2.5 text-left transition-colors",
        active ? "bg-selected" : "hover:bg-surface-elevated/70",
      )}
      aria-current={active}
    >
      {active && <span className="absolute inset-y-0 left-0 w-[3px] bg-brand-gradient" />}
      <span className="relative mt-0.5">
        <UserAvatar name={c.contact.name} src={c.contact.avatar_url} size="md" />
        {c.handling_mode === "ai" && (
          <span className="absolute -bottom-0.5 -right-0.5 rounded-[6px] ring-2 ring-sidebar">
            <AgentAvatar size={14} />
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className={cn("truncate text-[13px]", c.unread_count ? "font-semibold" : "font-medium")}>{c.contact.name}</span>
          <PriorityIcon priority={c.priority} className={c.priority === "normal" || c.priority === "low" ? "hidden" : ""} />
          <span className={cn("num ml-auto shrink-0 text-[11px]", c.unread_count ? "font-semibold text-accent" : "text-muted-foreground")}>{listTime(c.last_message_at)}</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className={cn("flex min-w-0 flex-1 items-center gap-1 truncate text-xs", c.unread_count ? "text-foreground" : "text-muted-foreground")}>
            {c.last_message_sender === "ai" && <Bot className="h-3 w-3 shrink-0 text-primary dark:text-[#b48af7]" />}
            {c.last_message_sender === "human" && <Check className="h-3 w-3 shrink-0" />}
            <PreviewIcon text={c.last_message_preview} />
            <span className="truncate">{c.last_message_preview}</span>
          </span>
          {c.unread_count > 0 && <span className="num flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-white">{c.unread_count}</span>}
        </span>
        <span className="mt-1 flex items-center gap-1.5 overflow-hidden">
          <MessageCircle className="h-3 w-3 shrink-0 text-success/80" aria-label="WhatsApp" />
          <span className="num shrink-0 text-[11px] text-muted-foreground">{formatPhone(c.contact.phone).replace("+55 ", "")}</span>
          {c.handling_mode === "human" && assigneeName && <span className="truncate text-[11px] text-muted-foreground">· {assigneeName}</span>}
          {c.handling_mode === "unassigned" && <span className="shrink-0 text-[11px] font-medium text-warning">· Sem atendente</span>}
          {waiting && c.handling_mode !== "ai" && (
            <Tooltip content="Tempo aguardando resposta">
              <span className="num shrink-0 text-[11px] text-warning">· {since(c.last_inbound_at ?? c.last_message_at)}</span>
            </Tooltip>
          )}
          <span className="ml-auto flex shrink-0 gap-1">
            {tags.slice(0, 1).map((t) => (
              <TagPill key={t.id} tag={t} className="max-w-[90px] truncate" />
            ))}
            {tags.length > 1 && <span className="text-[10px] text-muted-foreground">+{tags.length - 1}</span>}
          </span>
        </span>
      </span>
    </button>
  );
});

export function ConversationList({ activeId, onSelect }: { activeId?: string; onSelect: (id: string) => void }) {
  const { ctx } = useSession();
  const [tab, setTab] = useState<InboxTab>("all");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [sort, setSort] = useState<InboxFilters["sort"]>("recent");
  const [adv, setAdv] = useState<Omit<InboxFilters, "tab" | "search" | "sort">>({});
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 250);
    return () => clearTimeout(t);
  }, [search]);

  const filters: InboxFilters = useMemo(() => ({ tab, search: debounced || undefined, sort, ...adv }), [tab, debounced, sort, adv]);
  const q = useQuery({ queryKey: qk.conversations(ctx.orgId, filters), queryFn: () => repo.listConversations(ctx, filters), placeholderData: (p) => p });
  const tags = useTags();
  const team = useTeam();
  const deps = useDepartments();
  const pipelines = usePipelines();
  const stages = useStages(pipelines.data?.find((p) => p.is_default)?.id);
  const tagsById = useMemo(() => new Map((tags.data ?? []).map((t) => [t.id, t])), [tags.data]);
  const names = useMemo(() => new Map((team.data ?? []).map((m) => [m.user_id, m.profile.full_name.split(" ")[0]!])), [team.data]);
  const advCount = Object.values(adv).filter((v) => v !== undefined && v !== false && v !== "").length;

  const setF = <K extends keyof typeof adv>(k: K, v: (typeof adv)[K]) => setAdv((p) => ({ ...p, [k]: v }));

  return (
    <div className="flex h-full flex-col bg-sidebar/40">
      <div className="space-y-2 border-b border-border p-2.5">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nome, telefone ou mensagem" className="h-8 pl-8 pr-7" aria-label="Pesquisar conversas" />
            {search && (
              <button onClick={() => setSearch("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label="Limpar pesquisa">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant={advCount ? "secondary" : "ghost"} size="icon-sm" className="relative" aria-label="Filtros avançados">
                <Filter />
                {advCount > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-white">{advCount}</span>}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold">Filtros</span>
                <Button variant="link" size="xs" onClick={() => setAdv({})} disabled={!advCount}>
                  Limpar
                </Button>
              </div>
              {(
                [
                  ["departmentId", "Departamento", deps.data?.map((d) => [d.id, d.name])],
                  ["assigneeId", "Atendente", team.data?.map((m) => [m.user_id, m.profile.full_name])],
                  ["tagId", "Etiqueta", tags.data?.map((t) => [t.id, t.name])],
                  ["priority", "Prioridade", (Object.keys(PRIORITY_META) as Priority[]).map((p) => [p, PRIORITY_META[p].label])],
                  ["stageId", "Etapa comercial", stages.data?.map((s) => [s.id, s.name])],
                ] as const
              ).map(([key, label, opts]) => (
                <div key={key} className="space-y-1">
                  <Label>{label}</Label>
                  <Select value={(adv[key] as string) ?? "all"} onValueChange={(v) => setF(key, v === "all" ? undefined : (v as never))}>
                    <SelectTrigger className="h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todos</SelectItem>
                      {opts?.map(([v, l]) => (
                        <SelectItem key={v} value={v}>
                          {l}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
              <div className="space-y-1">
                <Label>Canal</Label>
                <Select value="whatsapp" disabled>
                  <SelectTrigger className="h-8">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="whatsapp">WhatsApp</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <label className="flex items-center justify-between text-[13px]">
                Somente não lidas <Switch checked={!!adv.unreadOnly} onCheckedChange={(v) => setF("unreadOnly", v || undefined)} />
              </label>
              <label className="flex items-center justify-between text-[13px]">
                Somente sem resposta <Switch checked={!!adv.unansweredOnly} onCheckedChange={(v) => setF("unansweredOnly", v || undefined)} />
              </label>
            </PopoverContent>
          </Popover>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Ordenar">
                <ArrowDownUp />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Ordenar por</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={sort} onValueChange={(v) => setSort(v as never)}>
                {SORTS.map((s) => (
                  <DropdownMenuRadioItem key={s.key} value={s.key}>
                    {s.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="-mx-1 flex gap-0.5 overflow-x-auto px-1 pb-0.5" role="tablist">
          {TABS.map((t) => {
            const count = q.data?.counts[t.key];
            return (
              <button
                key={t.key}
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={cn(
                  "flex h-7 shrink-0 items-center gap-1 rounded-[6px] px-2 text-xs font-medium transition-colors",
                  tab === t.key ? "bg-surface-elevated text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t.key === "ai" && <Bot className="h-3 w-3" />}
                {t.label}
                {count !== undefined && t.key !== "resolved" && <span className={cn("num text-[10px]", tab === t.key ? "text-primary dark:text-[#b48af7]" : "opacity-70")}>{count}</span>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {q.isLoading ? (
          <LoadingSkeleton rows={8} />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.data!.items.length === 0 ? (
          debounced || advCount ? (
            <EmptyState icon={SearchX} title="Nenhuma conversa encontrada" description="Ajuste a pesquisa ou os filtros." compact />
          ) : (
            <EmptyState icon={MessageCircle} title="Nada por aqui" description={tab === "mine" ? "Nenhuma conversa atribuída a você." : "Quando houver conversas nesta aba, elas aparecerão aqui."} compact />
          )
        ) : (
          q.data!.items.map((c) => <ConversationItem key={c.id} c={c} active={c.id === activeId} tagsById={tagsById} assigneeName={c.assigned_user_id ? names.get(c.assigned_user_id) : undefined} onSelect={onSelect} />)
        )}
      </div>
    </div>
  );
}
