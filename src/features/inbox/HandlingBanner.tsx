import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bot, History, UserCheck } from "lucide-react";
import { useSession } from "@/app/session";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ConfirmationDialog, PermissionGuard } from "@/components/common/Guards";
import { qk, type useTeam } from "@/hooks/queries";
import { dateTime } from "@/lib/format";
import { repo, type ConversationView } from "@/services";
import { aiDisabledEvent, describeHandlingEvent, HANDLING_TITLE } from "./handling";

interface Props {
  conversation: ConversationView;
  assigneeName?: string;
  team: NonNullable<ReturnType<typeof useTeam>["data"]>;
  onRelease: () => Promise<unknown>;
  releasePending: boolean;
}

/** Faixa de estado do atendimento: aparece sempre que a IA está pausada, com o histórico de mudanças. */
export function HandlingBanner({ conversation: c, assigneeName, team, onRelease, releasePending }: Props) {
  const { ctx } = useSession();
  const [confirm, setConfirm] = useState(false);
  const paused = c.handling_mode !== "ai" && c.status !== "resolved";
  const events = useQuery({ queryKey: qk.handlingEvents(ctx.orgId, c.id), queryFn: () => repo.listHandlingEvents(ctx, c.id) });
  const list = events.data ?? [];
  if (!paused && !list.length) return null;

  const nameOf = (id?: string | null) => team.find((m) => m.user_id === id)?.profile.full_name || "Atendente";
  const since = aiDisabledEvent(list);
  const detail = [c.handling_mode === "human" && assigneeName ? `Responsável: ${assigneeName}` : null, since ? `IA desativada em ${dateTime(since.created_at)}` : null].filter(Boolean).join(" · ");

  return (
    <div className="flex shrink-0 items-center gap-2.5 border-b border-border bg-surface px-3 py-1.5 text-xs" role="status">
      {paused ? <UserCheck className="h-3.5 w-3.5 shrink-0 text-warning" /> : <Bot className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
      <div className="flex min-w-0 flex-1 flex-wrap gap-x-2">
        <span className="font-medium">{c.handling_mode === "ai" ? "IA ativa" : c.status === "resolved" ? "Atendimento finalizado" : HANDLING_TITLE[c.handling_mode]}</span>
        {paused && detail && <span className="max-w-full truncate text-muted-foreground" title={detail}>{detail}</span>}
      </div>
      <Popover>
        <PopoverTrigger asChild>
          <Button size="xs" variant="ghost">
            <History /> Histórico
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80">
          <p className="mb-2 text-xs font-semibold">Mudanças de responsabilidade</p>
          {events.isError ? (
            <p className="text-xs text-muted-foreground">Não foi possível carregar o histórico.</p>
          ) : list.length ? (
            <ol className="max-h-72 space-y-2 overflow-y-auto">
              {list.map((e) => (
                <li key={e.id} className="text-xs">
                  <p>{describeHandlingEvent(e, nameOf)}</p>
                  <p className="text-[11px] text-muted-foreground">{dateTime(e.created_at)}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-xs text-muted-foreground">Nenhuma mudança registrada.</p>
          )}
        </PopoverContent>
      </Popover>
      {paused && (
        <PermissionGuard permission="inbox.takeover">
          <Button size="xs" variant="secondary" onClick={() => setConfirm(true)} loading={releasePending}>
            <Bot /> Reativar IA
          </Button>
          <ConfirmationDialog
            open={confirm}
            onOpenChange={setConfirm}
            title="Reativar a IA?"
            description="A IA voltará a responder as próximas mensagens deste contato. Mensagens recebidas até agora não serão respondidas automaticamente."
            confirmLabel="Reativar IA"
            onConfirm={async () => {
              await onRelease();
            }}
          />
        </PermissionGuard>
      )}
    </div>
  );
}
