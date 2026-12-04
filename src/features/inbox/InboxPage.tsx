import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { MessagesSquare } from "lucide-react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useLocalState, useMediaQuery } from "@/hooks/use-local-state";
import { EmptyState } from "@/components/common/States";
import { BrandSymbol } from "@/components/brand/BrandLogo";
import { Kbd } from "@/components/ui/primitives";
import { ConversationList } from "./ConversationList";
import { ChatPanel } from "./ChatPanel";
import { ContactDetails } from "@/features/contacts/ContactDetails";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/app/session";
import { repo } from "@/services";
import { qk } from "@/hooks/queries";

function ResizeHandle() {
  return <PanelResizeHandle className="group relative w-px bg-border transition-colors data-[resize-handle-state=drag]:bg-primary data-[resize-handle-state=hover]:bg-primary/60" />;
}

function NoConversation() {
  return (
    <div className="chat-pattern flex h-full flex-col items-center justify-center gap-4 text-center">
      <div className="relative">
        <BrandSymbol size={48} />
        <div className="absolute -inset-4 -z-10 rounded-full bg-brand-gradient opacity-20 blur-2xl" />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-semibold">Selecione uma conversa</p>
        <p className="max-w-xs text-[13px] text-muted-foreground">
          Escolha um atendimento na lista ao lado. Use <Kbd>Ctrl</Kbd> <Kbd>K</Kbd> para buscar qualquer contato.
        </p>
      </div>
    </div>
  );
}

export function InboxPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const { ctx } = useSession();
  const desktop = useMediaQuery("(min-width: 1024px)");
  const [detailsOpen, setDetailsOpen] = useLocalState("metrica.inbox.details", true);
  // No celular a ficha é uma gaveta que só abre quando pedida (estado separado do desktop).
  const [mobileDetails, setMobileDetails] = useState(false);
  useEffect(() => setMobileDetails(false), [conversationId]);
  const select = useCallback((id: string) => navigate(`/app/inbox/${id}`), [navigate]);
  const conv = useQuery({ queryKey: qk.conversation(ctx.orgId, conversationId ?? ""), queryFn: () => repo.getConversation(ctx, conversationId!), enabled: !!conversationId });
  const contactId = conv.data?.contact_id;

  if (!desktop) {
    // Mobile/tablet: lista → chat → detalhes (sheet)
    return (
      <div className="h-full">
        {conversationId ? (
          <ChatPanel conversationId={conversationId} onBack={() => navigate("/app/inbox")} detailsOpen={false} onToggleDetails={() => setMobileDetails(true)} />
        ) : (
          <ConversationList onSelect={select} />
        )}
        <DialogPrimitive.Root open={!!conversationId && mobileDetails && !!contactId} onOpenChange={setMobileDetails}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
            <DialogPrimitive.Content className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-background shadow-pop" aria-describedby={undefined}>
              <DialogPrimitive.Title className="sr-only">Informações do cliente</DialogPrimitive.Title>
              {contactId && <ContactDetails contactId={contactId} onClose={() => setMobileDetails(false)} />}
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      </div>
    );
  }

  return (
    <PanelGroup direction="horizontal" autoSaveId="metrica.inbox.layout" className="h-full">
      <Panel id="list" order={1} defaultSize={26} minSize={20} maxSize={38}>
        <ConversationList activeId={conversationId} onSelect={select} />
      </Panel>
      <ResizeHandle />
      <Panel id="chat" order={2} defaultSize={detailsOpen ? 50 : 74} minSize={34}>
        {conversationId ? (
          <ChatPanel conversationId={conversationId} detailsOpen={detailsOpen} onToggleDetails={() => setDetailsOpen(!detailsOpen)} />
        ) : (
          <NoConversation />
        )}
      </Panel>
      {detailsOpen && conversationId && (
        <>
          <ResizeHandle />
          <Panel id="details" order={3} defaultSize={24} minSize={20} maxSize={36} className="bg-sidebar/40">
            {contactId ? (
              <ContactDetails contactId={contactId} onClose={() => setDetailsOpen(false)} />
            ) : (
              <EmptyState icon={MessagesSquare} title={conv.isError ? "Conversa não encontrada" : "Carregando…"} compact />
            )}
          </Panel>
        </>
      )}
    </PanelGroup>
  );
}
