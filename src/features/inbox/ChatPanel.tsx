import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { ArrowDown, Loader2 } from "lucide-react";
import { useSession } from "@/app/session";
import { repo, type SendMessageInput } from "@/services";
import { qk, useAction, useTeam, errorMessage } from "@/hooks/queries";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/common/States";
import { Skeleton } from "@/components/ui/primitives";
import { dayLabel } from "@/lib/format";
import { uid } from "@/lib/utils";
import type { Message, Priority } from "@/types/domain";
import { toast } from "sonner";
import { ChatMessage } from "./ChatMessage";
import { ConversationHeader } from "./ConversationHeader";
import { MessageComposer } from "./MessageComposer";
import { HandlingBanner } from "./HandlingBanner";

type Page = { items: Message[]; hasMore: boolean };
const PAGE = 30;

export function ChatPanel({ conversationId, onBack, detailsOpen, onToggleDetails }: { conversationId: string; onBack?: () => void; detailsOpen: boolean; onToggleDetails: () => void }) {
  const { ctx, profile } = useSession();
  const qc = useQueryClient();
  const team = useTeam();
  const scroller = useRef<HTMLDivElement>(null);
  const topSentinel = useRef<HTMLDivElement>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [showJump, setShowJump] = useState(false);

  const convKey = qk.conversation(ctx.orgId, conversationId);
  const msgKey = qk.messages(ctx.orgId, conversationId);
  const conv = useQuery({ queryKey: convKey, queryFn: () => repo.getConversation(ctx, conversationId) });
  const msgs = useInfiniteQuery({
    queryKey: msgKey,
    queryFn: ({ pageParam }) => repo.listMessages(ctx, conversationId, { before: pageParam, limit: PAGE }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.hasMore ? last.items[0]?.created_at : undefined),
  });

  const all = useMemo(() => (msgs.data ? [...msgs.data.pages].reverse().flatMap((p) => p.items) : []), [msgs.data]);
  const byId = useMemo(() => new Map(all.map((m) => [m.id, m])), [all]);

  // ── marcar como lida ──
  const unread = conv.data?.unread_count ?? 0;
  useEffect(() => {
    if (unread > 0) void repo.markAsRead(ctx, conversationId).catch(() => undefined);
  }, [unread, conversationId, ctx]);

  // ── posicionamento do scroll ──
  const prevHeight = useRef<number | null>(null);
  const lastId = useRef<string | null>(null);
  const initialized = useRef(false);
  useEffect(() => {
    initialized.current = false;
    lastId.current = null;
    setReplyTo(null);
  }, [conversationId]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !all.length) return;
    const newest = all[all.length - 1]!;
    if (!initialized.current) {
      el.scrollTop = el.scrollHeight;
      initialized.current = true;
    } else if (prevHeight.current !== null) {
      // mensagens antigas foram inseridas no topo: preserva a posição visual
      el.scrollTop += el.scrollHeight - prevHeight.current;
      prevHeight.current = null;
    } else if (newest.id !== lastId.current) {
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
      if (nearBottom || newest.sender_id === ctx.userId) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      else setShowJump(true);
    }
    lastId.current = newest.id;
  }, [all, ctx.userId]);

  const loadOlder = useCallback(() => {
    if (!msgs.hasNextPage || msgs.isFetchingNextPage) return;
    prevHeight.current = scroller.current?.scrollHeight ?? null;
    void msgs.fetchNextPage();
  }, [msgs]);

  useEffect(() => {
    const el = topSentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && initialized.current && loadOlder(), { root: scroller.current, rootMargin: "200px 0px 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [loadOlder]);

  // ── ações ──
  // Inclui o contato: prioridade, responsável e histórico aparecem no painel lateral.
  const invalidate = [convKey, qk.conversations(ctx.orgId), ["contact", ctx.orgId]];
  const takeover = useAction(() => repo.takeover(ctx, conversationId), { success: "Você assumiu o atendimento. IA pausada para este contato.", invalidate, exclusive: true });
  const release = useAction(() => repo.releaseToAi(ctx, conversationId), { success: "Atendimento devolvido à IA.", invalidate, exclusive: true });
  const close = useAction(() => repo.closeConversation(ctx, conversationId), { success: "Atendimento finalizado.", invalidate, exclusive: true });
  const reopen = useAction(() => repo.reopenConversation(ctx, conversationId), { success: "Atendimento reaberto.", invalidate, exclusive: true });
  const priority = useAction((p: Priority) => repo.setPriority(ctx, conversationId, p), { success: "Prioridade atualizada.", invalidate });
  const mute = useAction(() => repo.toggleMute(ctx, conversationId), { invalidate });

  /** Envio com inserção otimista (status "aguardando envio"). Sem retentativa automática. */
  const send = async (input: Omit<SendMessageInput, "conversation_id">) => {
    const temp: Message = {
      id: `tmp-${input.client_message_id}`,
      organization_id: ctx.orgId,
      conversation_id: conversationId,
      contact_id: conv.data!.contact_id,
      client_message_id: input.client_message_id,
      direction: "outbound",
      sender_type: "human",
      sender_id: ctx.userId,
      sender_name: profile?.full_name,
      message_type: input.message_type,
      content: input.content,
      media_url: input.media?.url,
      media_filename: input.media?.filename,
      media_mimetype: input.media?.mimetype,
      media_size: input.media?.size,
      media_duration_sec: input.media?.duration_sec,
      quoted_message_id: input.quoted_message_id,
      status: "pending",
      created_at: new Date().toISOString(),
    };
    qc.setQueryData<InfiniteData<Page>>(msgKey, (old) => (old ? { ...old, pages: [{ ...old.pages[0]!, items: [...old.pages[0]!.items, temp] }, ...old.pages.slice(1)] } : old));
    try {
      await repo.sendMessage(ctx, { ...input, conversation_id: conversationId });
    } catch (e) {
      qc.setQueryData<InfiniteData<Page>>(msgKey, (old) => (old ? { ...old, pages: old.pages.map((p) => ({ ...p, items: p.items.filter((m) => m.id !== temp.id) })) } : old));
      toast.error(errorMessage(e));
      throw e;
    } finally {
      void qc.invalidateQueries({ queryKey: msgKey });
      void qc.invalidateQueries({ queryKey: qk.conversations(ctx.orgId) });
    }
  };

  const retry = (m: Message) =>
    void send({
      message_type: m.message_type,
      content: m.content,
      client_message_id: uid(), // nova tentativa explícita do usuário → novo id
      quoted_message_id: m.quoted_message_id,
      media: m.media_url ? { url: m.media_url, filename: m.media_filename ?? "arquivo", mimetype: m.media_mimetype ?? "", size: m.media_size ?? 0 } : undefined,
    }).catch(() => undefined);

  const note = async (text: string) => {
    try {
      await repo.addInternalNote(ctx, conversationId, text);
      void qc.invalidateQueries({ queryKey: msgKey });
    } catch (e) {
      toast.error(errorMessage(e));
      throw e;
    }
  };

  if (conv.isError) return <ErrorState error={conv.error} onRetry={() => conv.refetch()} className="h-full" />;
  if (!conv.data)
    return (
      <div className="flex h-full flex-col">
        <div className="flex h-14 items-center gap-3 border-b border-border px-3">
          <Skeleton className="h-9 w-9 rounded-full" />
          <Skeleton className="h-4 w-40" />
        </div>
        <div className="flex-1" />
      </div>
    );
  const c = conv.data;
  const assigneeName = team.data?.find((m) => m.user_id === c.assigned_user_id)?.profile.full_name;

  return (
    <div className="flex h-full min-w-0 flex-col">
      <ConversationHeader
        c={c}
        assigneeName={assigneeName}
        onBack={onBack}
        detailsOpen={detailsOpen}
        onToggleDetails={onToggleDetails}
        actions={{
          takeover: () => takeover.mutate(undefined),
          release: () => release.mutateAsync(undefined),
          close: () => close.mutateAsync(undefined),
          reopen: () => reopen.mutate(undefined),
          priority: (p) => priority.mutate(p),
          mute: () => mute.mutate(undefined),
        }}
        pending={{ takeover: takeover.isPending, release: release.isPending }}
      />

      <HandlingBanner conversation={c} assigneeName={assigneeName} team={team.data ?? []} onRelease={() => release.mutateAsync(undefined)} releasePending={release.isPending} />

      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          className="chat-pattern h-full overflow-y-auto pb-3"
          onScroll={(e) => {
            const el = e.currentTarget;
            if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) setShowJump(false);
          }}
          role="log"
          aria-live="polite"
          aria-label="Mensagens"
        >
          <div ref={topSentinel} className="h-px" />
          {msgs.isFetchingNextPage && (
            <div className="flex justify-center py-3 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
          )}
          {!msgs.hasNextPage && all.length > 0 && <p className="py-4 text-center text-[11px] text-muted-foreground">Início da conversa</p>}
          {msgs.isLoading && (
            <div className="space-y-3 p-4">
              {[60, 40, 72, 50].map((w, i) => (
                <div key={i} className={i % 2 ? "flex justify-end" : ""}>
                  <Skeleton className="h-10 rounded-[12px]" style={{ width: `${w}%` }} />
                </div>
              ))}
            </div>
          )}
          {all.map((m, i) => {
            const prev = all[i - 1];
            const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
            const grouped =
              !!prev && !newDay && prev.sender_type === m.sender_type && prev.sender_id === m.sender_id && prev.message_type !== "event" && prev.message_type !== "note" && m.message_type !== "note" &&
              Date.parse(m.created_at) - Date.parse(prev.created_at) < 5 * 60_000;
            return (
              <Fragment key={m.id}>
                {newDay && (
                  <div className="sticky top-1 z-[1] my-3 flex justify-center">
                    <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-[11px] font-medium capitalize text-muted-foreground shadow-soft">{dayLabel(m.created_at)}</span>
                  </div>
                )}
                <ChatMessage m={m} grouped={grouped} quoted={m.quoted_message_id ? byId.get(m.quoted_message_id) : null} onReply={c.status !== "resolved" ? setReplyTo : undefined} onOpenImage={setImage} onRetry={retry} />
              </Fragment>
            );
          })}
        </div>
        {showJump && (
          <Button size="xs" variant="secondary" className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-pop" onClick={() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" })}>
            <ArrowDown /> Novas mensagens
          </Button>
        )}
      </div>

      <MessageComposer
        key={c.id}
        conversation={c}
        replyTo={replyTo}
        onClearReply={() => setReplyTo(null)}
        onSend={send}
        onNote={note}
        onTakeover={() => takeover.mutate(undefined)}
        onReopen={() => reopen.mutate(undefined)}
        takeoverPending={takeover.isPending}
      />

      <Dialog open={!!image} onOpenChange={(v) => !v && setImage(null)}>
        <DialogContent className="max-w-3xl p-2">
          <DialogTitle className="sr-only">Imagem</DialogTitle>
          {image && <img src={image} alt="Imagem da conversa" className="max-h-[80vh] w-full rounded-md object-contain" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
