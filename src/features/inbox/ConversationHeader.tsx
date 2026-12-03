import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRightLeft, Bell, BellOff, Bot, CalendarClock, CheckCircle2, ExternalLink, Flag, ListPlus, MessageCircle, MoreHorizontal, PanelRight, RotateCcw, UserCheck } from "lucide-react";
import { useSession } from "@/app/session";
import type { ConversationView } from "@/services";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/primitives";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { UserAvatar } from "@/components/common/UserAvatar";
import { ConversationStatusBadge, HandlingBadge, PRIORITY_META } from "@/components/common/StatusBadge";
import { ConfirmationDialog, PermissionGuard } from "@/components/common/Guards";
import { formatPhone } from "@/lib/phone";
import type { Priority } from "@/types/domain";
import { FollowupDialog, TaskDialog, TransferDialog } from "@/features/shared/dialogs";

interface Props {
  c: ConversationView;
  assigneeName?: string;
  onBack?: () => void;
  onToggleDetails: () => void;
  detailsOpen: boolean;
  actions: {
    takeover: () => void;
    release: () => Promise<unknown>;
    close: () => Promise<unknown>;
    reopen: () => void;
    priority: (p: Priority) => void;
    mute: () => void;
  };
  pending: { takeover?: boolean; release?: boolean };
}

export function ConversationHeader({ c, assigneeName, onBack, onToggleDetails, detailsOpen, actions, pending }: Props) {
  const { ctx } = useSession();
  const [transfer, setTransfer] = useState(false);
  const [followup, setFollowup] = useState(false);
  const [task, setTask] = useState(false);
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const mine = c.assigned_user_id === ctx.userId;

  return (
    <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-border bg-background px-3">
      {onBack && (
        <Button variant="ghost" size="icon-sm" onClick={onBack} aria-label="Voltar para a lista">
          <ArrowLeft />
        </Button>
      )}
      <UserAvatar name={c.contact.name} src={c.contact.avatar_url} size="md" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-semibold">{c.contact.name}</span>
          <span className="hidden sm:inline-flex">
            <ConversationStatusBadge status={c.status} />
          </span>
          {c.muted && <BellOff className="h-3.5 w-3.5 text-muted-foreground" aria-label="Silenciada" />}
        </div>
        <div className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap text-xs text-muted-foreground">
          <MessageCircle className="h-3 w-3 shrink-0 text-success/80" />
          <span className="num shrink-0">{formatPhone(c.contact.phone)}</span>
          <span className="hidden min-w-0 items-center gap-1.5 md:flex">
            ·
            <HandlingBadge mode={c.handling_mode} assigneeName={assigneeName} />
            {c.handling_mode === "human" && <span className="hidden text-[11px] 2xl:inline">IA pausada</span>}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1">
        <PermissionGuard permission="inbox.takeover">
          {c.status !== "resolved" &&
            (c.handling_mode !== "human" || !mine ? (
              <Button size="sm" variant={c.handling_mode === "ai" ? "brand" : "default"} onClick={actions.takeover} loading={pending.takeover} className="hidden sm:inline-flex">
                <UserCheck /> Assumir
              </Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setConfirmRelease(true)} loading={pending.release} className="hidden sm:inline-flex">
                <Bot /> Devolver à IA
              </Button>
            ))}
        </PermissionGuard>
        {c.status === "resolved" ? (
          <Button size="sm" variant="secondary" onClick={actions.reopen} className="hidden sm:inline-flex">
            <RotateCcw /> Reabrir
          </Button>
        ) : (
          <Tooltip content="Finalizar atendimento">
            <Button size="icon-sm" variant="ghost" onClick={() => setConfirmClose(true)} aria-label="Finalizar atendimento">
              <CheckCircle2 />
            </Button>
          </Tooltip>
        )}
        <Tooltip content={detailsOpen ? "Ocultar informações" : "Informações do cliente"}>
          <Button size="icon-sm" variant={detailsOpen ? "secondary" : "ghost"} onClick={onToggleDetails} aria-label="Informações do cliente">
            <PanelRight />
          </Button>
        </Tooltip>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="Mais opções">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <PermissionGuard permission="inbox.takeover">
              <DropdownMenuItem className="sm:hidden" onSelect={actions.takeover}>
                <UserCheck /> Assumir atendimento
              </DropdownMenuItem>
              <DropdownMenuItem disabled={c.handling_mode === "ai"} onSelect={() => setConfirmRelease(true)}>
                <Bot /> Devolver atendimento à IA
              </DropdownMenuItem>
            </PermissionGuard>
            <PermissionGuard permission="inbox.transfer">
              <DropdownMenuItem onSelect={() => setTransfer(true)}>
                <ArrowRightLeft /> Transferir / atribuir
              </DropdownMenuItem>
            </PermissionGuard>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Flag className="h-4 w-4 text-muted-foreground" /> Prioridade
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={c.priority} onValueChange={(v) => actions.priority(v as Priority)}>
                  {(Object.keys(PRIORITY_META) as Priority[]).map((p) => (
                    <DropdownMenuRadioItem key={p} value={p}>
                      {PRIORITY_META[p].label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setFollowup(true)}>
              <CalendarClock /> Agendar follow-up
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setTask(true)}>
              <ListPlus /> Criar tarefa
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {c.status === "resolved" ? (
              <DropdownMenuItem onSelect={actions.reopen}>
                <RotateCcw /> Reabrir atendimento
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => setConfirmClose(true)}>
                <CheckCircle2 /> Finalizar atendimento
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={actions.mute}>
              {c.muted ? <Bell /> : <BellOff />} {c.muted ? "Reativar notificações" : "Silenciar notificações"}
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to={`/app/contacts/${c.contact_id}`}>
                <ExternalLink /> Abrir ficha do contato
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <TransferDialog open={transfer} onOpenChange={setTransfer} conversationId={c.id} />
      <FollowupDialog open={followup} onOpenChange={setFollowup} contactId={c.contact_id} contactName={c.contact.name} />
      <TaskDialog open={task} onOpenChange={setTask} contactId={c.contact_id} />
      <ConfirmationDialog
        open={confirmRelease}
        onOpenChange={setConfirmRelease}
        title="Devolver atendimento à IA?"
        description="O Agente SDR voltará a responder este contato e os follow-ups automáticos pausados serão retomados conforme as regras configuradas."
        confirmLabel="Devolver à IA"
        onConfirm={async () => {
          await actions.release();
        }}
      />
      <ConfirmationDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title="Finalizar atendimento?"
        description="A conversa irá para a aba Finalizadas. Ela pode ser reaberta a qualquer momento."
        confirmLabel="Finalizar"
        onConfirm={async () => {
          await actions.close();
        }}
      />
    </div>
  );
}
