import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertTriangle, Download, GitMerge, MoreHorizontal, Plus, Search, Tag as TagIcon, Upload, UserCheck, Users, X, MessageSquare, ListPlus, Briefcase } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/app/session";
import { repo, type ContactListItem, type ContactQuery } from "@/services";
import { errorMessage, qk, useAction, usePipelines, useStages, useTags, useTeam } from "@/hooks/queries";
import { PageHeader } from "@/components/common/Cards";
import { DataTable, type Column } from "@/components/common/DataTable";
import { EmptyState, ErrorState } from "@/components/common/States";
import { PermissionGuard, ConfirmationDialog } from "@/components/common/Guards";
import { UserAvatar } from "@/components/common/UserAvatar";
import { AiStatusDot, TagPill } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge, Label, Tooltip } from "@/components/ui/primitives";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TaskDialog } from "@/features/shared/dialogs";
import { dateShort, relative } from "@/lib/format";
import { formatPhone, normalizePhone } from "@/lib/phone";
import { downloadText, parseCsv, toCsv } from "@/lib/csv";

const SOURCES = ["Meta Ads", "Google", "Orgânico", "Indicação", "Site", "Manual"];

const contactSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome."),
  phone: z.string().refine((v) => normalizePhone(v).length >= 12, "Telefone inválido (inclua o DDD)."),
  email: z.union([z.literal(""), z.string().email("E-mail inválido.")]),
  company: z.string().optional(),
  source: z.string(),
});

function ContactFormDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { ctx } = useSession();
  const navigate = useNavigate();
  const form = useForm<z.infer<typeof contactSchema>>({ resolver: zodResolver(contactSchema), defaultValues: { name: "", phone: "", email: "", company: "", source: "Manual" } });
  useEffect(() => {
    if (open) form.reset();
  }, [open, form]);
  const create = useAction((v: z.infer<typeof contactSchema>) => repo.createContact(ctx, { ...v, email: v.email || null, company: v.company || null, tag_ids: [] }), {
    success: "Contato cadastrado.",
    invalidate: [qk.contacts(ctx.orgId)],
    onSuccess: (c) => {
      onOpenChange(false);
      navigate(`/app/contacts/${c.id}`);
    },
  });
  const phone = form.watch("phone");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Novo contato</DialogTitle>
          <DialogDescription>O telefone é normalizado no padrão do WhatsApp e verificado contra duplicidades.</DialogDescription>
        </DialogHeader>
        <form id="contact-form" onSubmit={form.handleSubmit((v) => create.mutate(v))} className="grid grid-cols-2 gap-3">
          <div className="col-span-2 space-y-1">
            <Label>Nome</Label>
            <Input autoFocus {...form.register("name")} />
            {form.formState.errors.name && <p className="text-xs text-danger">{form.formState.errors.name.message}</p>}
          </div>
          <div className="space-y-1">
            <Label>WhatsApp</Label>
            <Input placeholder="(12) 99999-9999" {...form.register("phone")} />
            {form.formState.errors.phone ? <p className="text-xs text-danger">{form.formState.errors.phone.message}</p> : phone && <p className="num text-[11px] text-muted-foreground">{formatPhone(normalizePhone(phone))}</p>}
          </div>
          <div className="space-y-1">
            <Label>Origem</Label>
            <Select value={form.watch("source")} onValueChange={(v) => form.setValue("source", v)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SOURCES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>E-mail</Label>
            <Input type="email" {...form.register("email")} />
            {form.formState.errors.email && <p className="text-xs text-danger">{form.formState.errors.email.message}</p>}
          </div>
          <div className="space-y-1">
            <Label>Empresa</Label>
            <Input {...form.register("company")} />
          </div>
        </form>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="contact-form" loading={create.isPending}>
            Cadastrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { ctx } = useSession();
  const qc = useQueryClient();
  const [rows, setRows] = useState<string[][]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: number; dup: number; invalid: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) {
      setRows([]);
      setResult(null);
    }
  }, [open]);
  const header = rows[0]?.map((h) => h.trim().toLowerCase()) ?? [];
  const idx = (names: string[]) => header.findIndex((h) => names.includes(h));
  const iName = idx(["nome", "name"]);
  const iPhone = idx(["telefone", "phone", "whatsapp", "celular"]);
  const iEmail = idx(["email", "e-mail"]);
  const data = rows.slice(1);

  const run = async () => {
    setBusy(true);
    let ok = 0, dup = 0, invalid = 0;
    for (const r of data.slice(0, 500)) {
      const name = r[iName]?.trim();
      const phone = normalizePhone(r[iPhone] ?? "");
      if (!name || phone.length < 12) {
        invalid++;
        continue;
      }
      try {
        await repo.createContact(ctx, { name, phone, email: iEmail >= 0 ? r[iEmail]?.trim() || null : null, company: null, source: "Importação CSV", tag_ids: [] });
        ok++;
      } catch (e) {
        if (errorMessage(e).includes("Já existe")) dup++;
        else invalid++;
      }
    }
    setResult({ ok, dup, invalid });
    setBusy(false);
    void qc.invalidateQueries({ queryKey: qk.contacts(ctx.orgId) });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Importar contatos (CSV)</DialogTitle>
          <DialogDescription>Colunas aceitas: nome, telefone, email. Números são normalizados e duplicidades são ignoradas. Limite de 500 linhas por arquivo.</DialogDescription>
        </DialogHeader>
        {result ? (
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ["Importados", result.ok, "text-success"],
              ["Duplicados", result.dup, "text-warning"],
              ["Inválidos", result.invalid, "text-danger"],
            ].map(([l, v, c]) => (
              <div key={l as string} className="rounded-md border border-border p-3">
                <div className={`num text-2xl font-semibold ${c}`}>{v}</div>
                <div className="text-xs text-muted-foreground">{l}</div>
              </div>
            ))}
          </div>
        ) : rows.length === 0 ? (
          <button onClick={() => fileRef.current?.click()} className="flex flex-col items-center gap-2 rounded-md border border-dashed border-border p-8 text-[13px] text-muted-foreground hover:bg-surface-elevated">
            <Upload className="h-5 w-5" /> Selecionar arquivo .csv
          </button>
        ) : (
          <div className="space-y-2">
            {(iName < 0 || iPhone < 0) && (
              <p className="flex items-center gap-1.5 text-xs text-danger">
                <AlertTriangle className="h-3.5 w-3.5" /> Colunas "nome" e "telefone" são obrigatórias.
              </p>
            )}
            <p className="text-xs text-muted-foreground">{data.length} linhas encontradas. Pré-visualização:</p>
            <div className="max-h-48 overflow-auto rounded-sm border border-border text-xs">
              <table className="w-full">
                <tbody>
                  {rows.slice(0, 6).map((r, i) => (
                    <tr key={i} className={i === 0 ? "bg-surface-elevated font-medium" : "border-t border-border/60"}>
                      {r.slice(0, 4).map((c, j) => (
                        <td key={j} className="px-2 py-1">
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            if (f.size > 2_000_000) return toast.error("Arquivo acima de 2 MB.");
            setRows(parseCsv(await f.text()));
          }}
        />
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {result ? "Fechar" : "Cancelar"}
          </Button>
          {!result && (
            <Button disabled={!data.length || iName < 0 || iPhone < 0} loading={busy} onClick={() => void run()}>
              Importar {data.length ? `${Math.min(500, data.length)} contatos` : ""}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ContactsPage() {
  const { ctx, can } = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tags = useTags();
  const team = useTeam();
  const pipes = usePipelines();
  const defaultPipe = pipes.data?.find((p) => p.is_default);
  const stages = useStages(defaultPipe?.id);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [query, setQuery] = useState<ContactQuery>({ page: 1, pageSize: 20, sort: { field: "last_interaction_at", dir: "desc" } });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [importOpen, setImportOpen] = useState(false);
  const [mergePair, setMergePair] = useState<[ContactListItem, string] | null>(null);
  const [taskFor, setTaskFor] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 250);
    return () => clearTimeout(t);
  }, [search]);
  const q2 = useMemo(() => ({ ...query, search: debounced || undefined, page: debounced !== (query.search ?? "") ? 1 : query.page }), [query, debounced]);
  const list = useQuery({ queryKey: qk.contacts(ctx.orgId, q2), queryFn: () => repo.listContacts(ctx, q2), placeholderData: (p) => p });

  const tagsById = useMemo(() => new Map((tags.data ?? []).map((t) => [t.id, t])), [tags.data]);
  const names = useMemo(() => new Map((team.data ?? []).map((m) => [m.user_id, m.profile.full_name])), [team.data]);
  const newOpen = params.get("new") === "1";

  const bulkTag = useAction(async (tagId: string) => {
    for (const id of selected) {
      const c = list.data?.items.find((x) => x.id === id);
      if (c && !c.tag_ids.includes(tagId)) await repo.updateContact(ctx, id, { tag_ids: [...c.tag_ids, tagId] });
    }
  }, { success: "Etiqueta aplicada.", invalidate: [qk.contacts(ctx.orgId)], onSuccess: () => setSelected(new Set()) });
  const bulkAssign = useAction(async (userId: string) => {
    for (const id of selected) await repo.updateContact(ctx, id, { assigned_user_id: userId });
  }, { success: "Responsável atribuído.", invalidate: [qk.contacts(ctx.orgId)], onSuccess: () => setSelected(new Set()) });
  const createOpp = useAction((contactId: string) => repo.createOpportunity(ctx, { contact_id: contactId, pipeline_id: defaultPipe!.id, stage_id: stages.data![0]!.id, title: "Nova oportunidade", estimated_value: 0 }), {
    success: "Oportunidade criada em Novo lead.",
    invalidate: [["opportunities", ctx.orgId], qk.contacts(ctx.orgId)],
  });

  const openConversation = async (contactId: string) => {
    const convs = await repo.listContactConversations(ctx, contactId);
    if (convs[0]) navigate(`/app/inbox/${convs[0].id}`);
    else toast.info("Este contato ainda não possui conversa.", { description: "Conversas são iniciadas pelo cliente ou por um disparo autorizado via n8n." });
  };

  const exportCsv = async () => {
    const all = await repo.listContacts(ctx, { ...q2, page: 1, pageSize: 5000 });
    downloadText(
      `contatos-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        all.items.map((c) => ({ ...c, source: c.source.source, assignee: names.get(c.assigned_user_id ?? "") ?? "", stage: c.stage?.name ?? "", tags: c.tag_ids.map((t) => tagsById.get(t)?.name).join("; ") })),
        [
          { key: "name", label: "Nome" },
          { key: "phone", label: "Telefone" },
          { key: "email", label: "E-mail" },
          { key: "source", label: "Origem" },
          { key: "assignee", label: "Responsável" },
          { key: "stage", label: "Etapa" },
          { key: "tags", label: "Etiquetas" },
          { key: "created_at", label: "Cadastro" },
        ],
      ),
    );
    toast.success(`${all.items.length} contatos exportados.`, { description: "A exportação é registrada na auditoria." });
  };

  const columns: Column<ContactListItem>[] = [
    {
      key: "name",
      header: "Nome",
      sortable: true,
      cell: (c) => (
        <div className="flex items-center gap-2.5">
          <UserAvatar name={c.name} size="sm" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-medium">
              <span className="truncate">{c.name}</span>
              {c.duplicate_of && (
                <Tooltip content="Possível duplicidade: mesmo número (com/sem nono dígito)">
                  <Badge variant="warning">
                    <AlertTriangle /> Duplicado
                  </Badge>
                </Tooltip>
              )}
            </div>
            {c.company && <div className="truncate text-[11px] text-muted-foreground">{c.company}</div>}
          </div>
        </div>
      ),
    },
    { key: "phone", header: "Telefone", cell: (c) => <span className="num whitespace-nowrap">{formatPhone(c.phone)}</span> },
    { key: "email", header: "E-mail", cell: (c) => <span className="block max-w-[180px] truncate text-muted-foreground">{c.email ?? "—"}</span> },
    { key: "source", header: "Origem", cell: (c) => c.source.source },
    { key: "assignee", header: "Responsável", cell: (c) => (c.assigned_user_id ? <span className="whitespace-nowrap">{names.get(c.assigned_user_id)}</span> : <span className="text-muted-foreground">—</span>) },
    {
      key: "tags",
      header: "Etiquetas",
      cell: (c) => (
        <div className="flex max-w-[180px] flex-wrap gap-1">
          {c.tag_ids.slice(0, 2).map((t) => tagsById.get(t) && <TagPill key={t} tag={tagsById.get(t)!} />)}
          {c.tag_ids.length > 2 && <span className="text-[11px] text-muted-foreground">+{c.tag_ids.length - 2}</span>}
        </div>
      ),
    },
    {
      key: "stage",
      header: "Etapa",
      cell: (c) =>
        c.stage ? (
          <span className="flex items-center gap-1.5 whitespace-nowrap text-xs">
            <span className="h-2 w-2 rounded-full" style={{ background: c.stage.color }} />
            {c.stage.name}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    { key: "last_interaction_at", header: "Última interação", sortable: true, cell: (c) => <span className="whitespace-nowrap text-muted-foreground">{relative(c.last_interaction_at)}</span> },
    { key: "ai", header: "IA", cell: (c) => <AiStatusDot enabled={c.ai_enabled} /> },
    { key: "created_at", header: "Cadastro", sortable: true, cell: (c) => <span className="num text-muted-foreground">{dateShort(c.created_at)}</span> },
    {
      key: "actions",
      header: "",
      cell: (c) => (
        <div onClick={(e) => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label="Ações">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void openConversation(c.id)}>
                <MessageSquare /> Abrir conversa
              </DropdownMenuItem>
              {can("crm.edit") && (
                <DropdownMenuItem onSelect={() => createOpp.mutate(c.id)}>
                  <Briefcase /> Criar oportunidade
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => setTaskFor(c.id)}>
                <ListPlus /> Criar tarefa
              </DropdownMenuItem>
              {c.duplicate_of && can("contacts.merge") && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setMergePair([c, c.duplicate_of!])}>
                    <GitMerge /> Mesclar duplicidade
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ];

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Contatos"
        description={list.data ? `${list.data.total} contatos` : "Base de contatos da organização"}
        actions={
          <>
            <PermissionGuard permission="contacts.import">
              <Button size="sm" variant="secondary" onClick={() => setImportOpen(true)}>
                <Upload /> Importar
              </Button>
            </PermissionGuard>
            <PermissionGuard permission="contacts.export">
              <Button size="sm" variant="secondary" onClick={() => void exportCsv()}>
                <Download /> Exportar
              </Button>
            </PermissionGuard>
            <PermissionGuard permission="contacts.edit">
              <Button size="sm" onClick={() => setParams({ new: "1" })}>
                <Plus /> Novo contato
              </Button>
            </PermissionGuard>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full max-w-xs">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nome, telefone ou e-mail" className="h-8 pl-8" />
          </div>
          {(
            [
              ["tagId", "Etiqueta", tags.data?.map((t) => [t.id, t.name])],
              ["assigneeId", "Responsável", [["none", "Sem responsável"], ...(team.data?.map((m) => [m.user_id, m.profile.full_name]) ?? [])]],
              ["source", "Origem", SOURCES.map((s) => [s, s])],
              ["aiStatus", "IA", [["on", "IA ligada"], ["off", "IA pausada"]]],
            ] as const
          ).map(([key, label, opts]) => (
            <Select key={key} value={(query[key] as string) ?? "all"} onValueChange={(v) => setQuery((q) => ({ ...q, page: 1, [key]: v === "all" ? undefined : v }))}>
              <SelectTrigger className="h-8 w-auto min-w-[120px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{label}: todos</SelectItem>
                {(opts as unknown as [string, string][] | undefined)?.map(([v, l]) => (
                  <SelectItem key={v} value={v}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ))}
          {selected.size > 0 && (
            <div className="ml-auto flex items-center gap-1.5 rounded-sm border border-primary/30 bg-selected px-2 py-1 text-xs">
              <span className="font-medium">{selected.size} selecionados</span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="xs" variant="ghost">
                    <TagIcon /> Etiqueta
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuLabel>Aplicar etiqueta</DropdownMenuLabel>
                  {tags.data?.map((t) => (
                    <DropdownMenuItem key={t.id} onSelect={() => bulkTag.mutate(t.id)}>
                      <span className="h-2 w-2 rounded-full" style={{ background: t.color }} /> {t.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="xs" variant="ghost">
                    <UserCheck /> Responsável
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  {team.data?.map((m) => (
                    <DropdownMenuItem key={m.user_id} onSelect={() => bulkAssign.mutate(m.user_id)}>
                      {m.profile.full_name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <Button size="icon-xs" variant="ghost" onClick={() => setSelected(new Set())} aria-label="Limpar seleção">
                <X />
              </Button>
            </div>
          )}
        </div>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {list.isError ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : (
          <DataTable
            columns={columns}
            rows={list.data?.items ?? []}
            loading={list.isFetching}
            sort={query.sort}
            onSort={(field) => setQuery((q) => ({ ...q, sort: { field: field as ContactQuery["sort"]["field"], dir: q.sort.field === field && q.sort.dir === "desc" ? "asc" : "desc" } }))}
            selected={can("contacts.edit") ? selected : undefined}
            onSelect={can("contacts.edit") ? setSelected : undefined}
            onRowClick={(c) => navigate(`/app/contacts/${c.id}`)}
            page={q2.page}
            pageSize={query.pageSize}
            total={list.data?.total}
            onPage={(page) => setQuery((q) => ({ ...q, page }))}
            empty={<EmptyState icon={Users} title="Nenhum contato encontrado" description="Ajuste a pesquisa ou cadastre um novo contato." />}
          />
        )}
      </div>

      <ContactFormDialog open={newOpen} onOpenChange={(v) => !v && setParams({})} />
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
      <TaskDialog open={!!taskFor} onOpenChange={(v) => !v && setTaskFor(null)} contactId={taskFor} />
      <ConfirmationDialog
        open={!!mergePair}
        onOpenChange={(v) => !v && setMergePair(null)}
        title="Mesclar contatos duplicados?"
        description={
          mergePair && (
            <>
              <strong>{mergePair[0].name}</strong> possui o mesmo número de outro contato (variação com/sem nono dígito). Conversas, oportunidades, tarefas, notas e etiquetas serão unificadas no registro mais antigo. Esta ação é registrada na auditoria.
            </>
          )
        }
        confirmLabel="Mesclar"
        onConfirm={async () => {
          const [c, otherId] = mergePair!;
          try {
            const other = await repo.getContact(ctx, otherId);
            // Mantém o registro mais antigo (normalmente o vinculado ao histórico original).
            const keep = c.created_at <= other.created_at ? c.id : other.id;
            const remove = keep === c.id ? other.id : c.id;
            await repo.mergeContacts(ctx, keep, remove);
            toast.success("Contatos mesclados.");
            void qc.invalidateQueries({ queryKey: qk.contacts(ctx.orgId) });
            void qc.invalidateQueries({ queryKey: qk.conversations(ctx.orgId) });
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
      />
    </div>
  );
}
