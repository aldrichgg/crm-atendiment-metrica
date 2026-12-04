import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SlidersHorizontal, Trash2 } from "lucide-react";
import { useSession } from "@/app/session";
import { qk, useAction, useQuickReplies, useTags, useTeam } from "@/hooks/queries";
import { repo, type BusinessHours, type CustomField } from "@/services";
import { Card, SectionTitle } from "@/components/common/Cards";
import { LoadingSkeleton } from "@/components/common/States";
import { TagPill } from "@/components/common/StatusBadge";
import { AVAILABILITY_LABEL } from "@/components/common/UserAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label, Switch } from "@/components/ui/primitives";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TeamMember } from "@/types/domain";

const settingsKey = (o: string) => ["settings", o] as const;
const fieldsKey = (o: string) => ["customFields", o] as const;

function useSettings() {
  const { ctx } = useSession();
  return useQuery({ queryKey: settingsKey(ctx.orgId), queryFn: () => repo.getSettings(ctx), enabled: !!ctx.orgId });
}

function Footer({ dirty, pending, onSave }: { dirty: boolean; pending: boolean; onSave: () => void }) {
  return (
    <div className="flex items-center justify-end gap-3">
      {dirty && <span className="text-xs text-muted-foreground">Alterações não salvas</span>}
      <Button size="sm" onClick={onSave} disabled={!dirty || pending}>
        {pending ? "Salvando…" : "Salvar alterações"}
      </Button>
    </div>
  );
}

// ───────────── Minhas preferências: disponibilidade ─────────────
export function AvailabilitySetting() {
  const { ctx } = useSession();
  const team = useTeam();
  const me = team.data?.find((m) => m.user_id === ctx.userId);
  const save = useAction((a: TeamMember["availability"]) => repo.setMyAvailability(ctx, a), { invalidate: [qk.team(ctx.orgId)], success: "Disponibilidade atualizada." });
  return (
    <Select value={me?.availability ?? "online"} onValueChange={(v) => save.mutate(v as TeamMember["availability"])} disabled={!me || save.isPending}>
      <SelectTrigger className="w-56">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {(["online", "away", "busy", "offline"] as const).map((a) => (
          <SelectItem key={a} value={a}>
            {a === "offline" ? "Offline (não recebe distribuição)" : AVAILABILITY_LABEL[a]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// ───────────── Dados da empresa ─────────────
export function CompanySettings() {
  const { ctx, org, refresh } = useSession();
  const [name, setName] = useState(org?.name ?? "");
  const [tz, setTz] = useState(org?.timezone ?? "America/Sao_Paulo");
  useEffect(() => {
    setName(org?.name ?? "");
    setTz(org?.timezone ?? "America/Sao_Paulo");
  }, [org?.name, org?.timezone]);
  const save = useAction(() => repo.saveOrganization(ctx, { name, timezone: tz }), { success: "Dados da empresa salvos.", onSuccess: () => void refresh() });
  const validTz = (() => {
    try {
      new Intl.DateTimeFormat("pt-BR", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  })();
  const dirty = name.trim() !== (org?.name ?? "") || tz.trim() !== (org?.timezone ?? "");
  return (
    <Card className="space-y-4 p-5">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1">
          <Label>Nome da empresa</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        </div>
        <div className="space-y-1">
          <Label>Identificador</Label>
          <Input value={org?.slug ?? ""} disabled />
        </div>
        <div className="space-y-1">
          <Label>Fuso horário</Label>
          <Input value={tz} onChange={(e) => setTz(e.target.value)} placeholder="America/Sao_Paulo" aria-invalid={!validTz} />
          {!validTz && <p className="text-[11px] text-danger">Fuso horário inválido. Ex.: America/Sao_Paulo</p>}
        </div>
        <div className="space-y-1">
          <Label>Plano</Label>
          <Input value={org?.plan ? org.plan[0]!.toUpperCase() + org.plan.slice(1) : "—"} disabled />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Identificador e plano são alterados pela equipe Metrica IA.</p>
      <Footer dirty={dirty} pending={save.isPending} onSave={() => name.trim().length >= 2 && validTz && save.mutate(undefined)} />
    </Card>
  );
}

// ───────────── Horários de funcionamento ─────────────
const DAYS: [string, string][] = [
  ["mon", "Segunda"],
  ["tue", "Terça"],
  ["wed", "Quarta"],
  ["thu", "Quinta"],
  ["fri", "Sexta"],
  ["sat", "Sábado"],
  ["sun", "Domingo"],
];
const DEFAULT_HOURS: BusinessHours = Object.fromEntries(
  DAYS.map(([k]) => [k, { open: k !== "sun", start: "08:00", end: k === "sat" ? "12:00" : "18:00" }]),
);

export function HoursSettings() {
  const { ctx } = useSession();
  const settings = useSettings();
  const [hours, setHours] = useState<BusinessHours>(DEFAULT_HOURS);
  const saved = settings.data?.business_hours && Object.keys(settings.data.business_hours).length ? settings.data.business_hours : DEFAULT_HOURS;
  useEffect(() => setHours(saved), [settings.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAction(() => repo.saveSettings(ctx, { business_hours: hours }), { invalidate: [settingsKey(ctx.orgId)], success: "Horários salvos." });
  const invalid = DAYS.some(([k]) => hours[k]?.open && hours[k]!.start >= hours[k]!.end);
  if (settings.isLoading) return <LoadingSkeleton rows={7} />;
  return (
    <Card className="space-y-2 p-5">
      {DAYS.map(([k, label]) => {
        const d = hours[k] ?? DEFAULT_HOURS[k]!;
        const set = (patch: Partial<typeof d>) => setHours((h) => ({ ...h, [k]: { ...d, ...patch } }));
        return (
          <div key={k} className="flex flex-wrap items-center gap-3">
            <Switch checked={d.open} onCheckedChange={(v) => set({ open: v })} aria-label={`${label} aberto`} />
            <span className="w-24 text-[13px]">{label}</span>
            <Input type="time" value={d.start} onChange={(e) => set({ start: e.target.value })} disabled={!d.open} className="w-28" />
            <span className="text-xs text-muted-foreground">até</span>
            <Input type="time" value={d.end} onChange={(e) => set({ end: e.target.value })} disabled={!d.open} className="w-28" />
            {d.open && d.start >= d.end && <span className="text-[11px] text-danger">O fim deve ser depois do início.</span>}
          </div>
        );
      })}
      <p className="pt-2 text-xs text-muted-foreground">Usado pelas regras de distribuição, pela variável {"{{horario}}"} das respostas rápidas e pelas automações.</p>
      <Footer dirty={JSON.stringify(hours) !== JSON.stringify(saved)} pending={save.isPending} onSave={() => !invalid && save.mutate(undefined)} />
    </Card>
  );
}

// ───────────── Etiquetas ─────────────
const TAG_COLORS = ["#7424E7", "#1AAFE2", "#22C55E", "#F59E0B", "#EF4444", "#EC4899", "#64748B"];

export function TagsSettings() {
  const { ctx } = useSession();
  const tags = useTags();
  const [name, setName] = useState("");
  const [color, setColor] = useState(TAG_COLORS[0]!);
  const invalidate = [qk.tags(ctx.orgId)];
  const add = useAction(() => repo.createTag(ctx, { name, color }), { invalidate, success: "Etiqueta criada.", onSuccess: () => setName("") });
  const del = useAction((id: string) => repo.deleteTag(ctx, id), { invalidate, success: "Etiqueta excluída." });
  const exists = tags.data?.some((t) => t.name.trim().toLowerCase() === name.trim().toLowerCase());
  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap gap-2">
        {tags.data?.length ? (
          tags.data.map((t) => (
            <span key={t.id} className="inline-flex items-center gap-1">
              <TagPill tag={t} />
              <button onClick={() => del.mutate(t.id)} className="rounded p-0.5 text-muted-foreground hover:text-danger" aria-label={`Excluir etiqueta ${t.name}`} disabled={del.isPending}>
                <Trash2 className="h-3 w-3" />
              </button>
            </span>
          ))
        ) : (
          <p className="text-xs text-muted-foreground">Nenhuma etiqueta cadastrada.</p>
        )}
      </div>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && !exists && !add.isPending) add.mutate(undefined);
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nova etiqueta" className="max-w-xs" maxLength={40} />
        <div className="flex gap-1">
          {TAG_COLORS.map((c) => (
            <button key={c} type="button" onClick={() => setColor(c)} className="h-5 w-5 rounded-full ring-offset-2 ring-offset-surface" style={{ background: c, boxShadow: c === color ? `0 0 0 2px ${c}` : undefined }} aria-label={`Cor ${c}`} />
          ))}
        </div>
        <Button size="sm" variant="secondary" type="submit" disabled={!name.trim() || exists || add.isPending}>
          Adicionar
        </Button>
        {exists && <span className="text-[11px] text-muted-foreground">Já existe uma etiqueta com esse nome.</span>}
      </form>
    </Card>
  );
}

// ───────────── Campos personalizados ─────────────
const FIELD_TYPES: Record<CustomField["type"], string> = { text: "Texto", number: "Número", date: "Data", select: "Lista de opções" };

export function FieldsSettings() {
  const { ctx } = useSession();
  const fields = useQuery({ queryKey: fieldsKey(ctx.orgId), queryFn: () => repo.listCustomFields(ctx), enabled: !!ctx.orgId });
  const [label, setLabel] = useState("");
  const [type, setType] = useState<CustomField["type"]>("text");
  const [options, setOptions] = useState("");
  const invalidate = [fieldsKey(ctx.orgId)];
  const opts = options.split(",").map((o) => o.trim()).filter(Boolean);
  const add = useAction(() => repo.createCustomField(ctx, { label, type, options: type === "select" ? opts : null }), {
    invalidate,
    success: "Campo criado.",
    onSuccess: () => {
      setLabel("");
      setOptions("");
    },
  });
  const del = useAction((id: string) => repo.deleteCustomField(ctx, id), { invalidate, success: "Campo excluído." });
  const valid = label.trim() && (type !== "select" || opts.length >= 2);
  return (
    <Card className="space-y-3 p-5">
      {fields.isLoading ? (
        <LoadingSkeleton rows={2} />
      ) : fields.data?.length ? (
        fields.data.map((f) => (
          <div key={f.id} className="flex items-center gap-2 rounded-sm border border-border p-2.5 text-[13px]">
            <SlidersHorizontal className="h-4 w-4 text-muted-foreground" />
            <span className="flex-1">
              {f.label} <span className="text-xs text-muted-foreground">· {FIELD_TYPES[f.type] ?? f.type}{f.options?.length ? `: ${f.options.join(", ")}` : ""}</span>
            </span>
            <button onClick={() => del.mutate(f.id)} className="rounded p-1 text-muted-foreground hover:text-danger" aria-label={`Excluir campo ${f.label}`} disabled={del.isPending}>
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))
      ) : (
        <p className="text-xs text-muted-foreground">Nenhum campo personalizado. Crie campos para guardar informações extras dos contatos.</p>
      )}
      <form
        className="grid gap-2 md:grid-cols-[1fr_180px_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !add.isPending) add.mutate(undefined);
        }}
      >
        <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Nome do campo (ex.: Cidade)" maxLength={60} />
        <Select value={type} onValueChange={(v) => setType(v as CustomField["type"])}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(FIELD_TYPES).map(([k, v]) => (
              <SelectItem key={k} value={k}>
                {v}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button size="sm" variant="secondary" type="submit" disabled={!valid || add.isPending}>
          Adicionar
        </Button>
        {type === "select" && <Input value={options} onChange={(e) => setOptions(e.target.value)} placeholder="Opções separadas por vírgula (mín. 2)" className="md:col-span-3" />}
      </form>
    </Card>
  );
}

// ───────────── Respostas rápidas ─────────────
export function QuickRepliesSettings({ departmentName }: { departmentName: (id?: string | null) => string | undefined }) {
  const { ctx } = useSession();
  const quick = useQuickReplies();
  const [title, setTitle] = useState("");
  const [shortcut, setShortcut] = useState("");
  const [category, setCategory] = useState("");
  const [content, setContent] = useState("");
  const invalidate = [qk.quickReplies(ctx.orgId)];
  const clean = shortcut.trim().replace(/^\//, "").toLowerCase();
  const taken = quick.data?.some((q) => q.shortcut.toLowerCase() === clean);
  const add = useAction(() => repo.createQuickReply(ctx, { title, shortcut: clean, category, content }), {
    invalidate,
    success: "Resposta rápida criada.",
    onSuccess: () => {
      setTitle("");
      setShortcut("");
      setCategory("");
      setContent("");
    },
  });
  const del = useAction((id: string) => repo.deleteQuickReply(ctx, id), { invalidate, success: "Resposta rápida excluída." });
  const valid = title.trim() && /^[a-z0-9_-]{1,30}$/.test(clean) && !taken && content.trim();
  return (
    <Card className="divide-y divide-border">
      {quick.data?.length ? (
        quick.data.map((q) => (
          <div key={q.id} className="flex items-start gap-3 p-3">
            <code className="rounded-[5px] bg-surface-elevated px-1.5 py-0.5 font-mono text-[11px] text-primary dark:text-[#b48af7]">/{q.shortcut}</code>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium">
                {q.title} <span className="text-xs font-normal text-muted-foreground">· {q.category}</span>
              </div>
              <div className="whitespace-pre-wrap text-xs text-muted-foreground">{q.content}</div>
            </div>
            <span className="text-[11px] text-muted-foreground">{q.visibility === "organization" ? "Organização" : q.visibility === "department" ? departmentName(q.department_id) : "Privada"}</span>
            <button onClick={() => del.mutate(q.id)} className="rounded p-1 text-muted-foreground hover:text-danger" aria-label={`Excluir ${q.title}`} disabled={del.isPending}>
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))
      ) : (
        <p className="p-3 text-xs text-muted-foreground">Nenhuma resposta rápida cadastrada.</p>
      )}
      <form
        className="space-y-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !add.isPending) add.mutate(undefined);
        }}
      >
        <SectionTitle>Nova resposta rápida</SectionTitle>
        <div className="grid gap-2 md:grid-cols-3">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título" maxLength={80} />
          <Input value={shortcut} onChange={(e) => setShortcut(e.target.value)} placeholder="Atalho (ex.: boasvindas)" maxLength={31} />
          <Input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Categoria (opcional)" maxLength={40} />
        </div>
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Texto da mensagem"
          maxLength={2000}
          rows={3}
          className="w-full rounded-sm border border-border bg-transparent px-3 py-2 text-[13px] outline-none focus:border-primary"
        />
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {taken ? "Esse atalho já existe." : <>Variáveis: {"{{cliente}} {{atendente}} {{empresa}} {{horario}}"}. Use "/" no compositor para inserir.</>}
          </p>
          <Button size="sm" variant="secondary" type="submit" disabled={!valid || add.isPending}>
            Adicionar
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ───────────── Privacidade e retenção ─────────────
export function PrivacySettings() {
  const { ctx } = useSession();
  const settings = useSettings();
  const [months, setMonths] = useState("24");
  useEffect(() => setMonths(String(settings.data?.retention_months ?? 24)), [settings.data]);
  const save = useAction(() => repo.saveSettings(ctx, { retention_months: Number(months) }), { invalidate: [settingsKey(ctx.orgId)], success: "Prazo de retenção salvo." });
  return (
    <Card className="space-y-4 p-5 text-[13px]">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex-1">Retenção de mensagens</span>
        <Select value={months} onValueChange={setMonths}>
          <SelectTrigger className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="12">12 meses</SelectItem>
            <SelectItem value="24">24 meses</SelectItem>
            <SelectItem value="60">60 meses</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <p className="text-xs text-muted-foreground">O prazo fica registrado para a política da organização. A exclusão automática de mensagens antigas ainda não está ativa.</p>
      <div className="rounded-sm border border-border p-3 text-xs text-muted-foreground">
        LGPD: exportação autorizada de dados do titular, solicitação de exclusão (anonimização com trilha de auditoria), minimização de dados e controle de acesso. Caso a organização trate dados sensíveis ou de saúde, ative controles adicionais de acesso e retenção reduzida.
      </div>
      <Footer dirty={months !== String(settings.data?.retention_months ?? 24)} pending={save.isPending} onSave={() => save.mutate(undefined)} />
    </Card>
  );
}
