import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { repo, type RealtimeEvent } from "@/services";

/**
 * Uma única inscrição Realtime por organização, montada no AppShell.
 * Cada evento invalida apenas as consultas afetadas (atualização seletiva).
 */
export function useRealtimeSync(orgId: string | null) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!orgId) return;
    const inv = (...keys: unknown[][]) => keys.forEach((queryKey) => qc.invalidateQueries({ queryKey }));
    const handler = (e: RealtimeEvent) => {
      switch (e.table) {
        case "crm_mensagens":
          if (e.conversationId) inv(["messages", orgId, e.conversationId]);
          // Notas internas do chat aparecem nas anotações e no histórico do contato.
          inv(["conversations", orgId], ["contact", orgId]);
          break;
        case "crm_conversas":
          inv(["conversations", orgId], ["conversation", orgId], ["dashboard", orgId], ["agents", orgId]);
          break;
        case "crm_contatos":
          inv(["contacts", orgId], ["contact", orgId], ["conversations", orgId]);
          break;
        case "crm_oportunidades":
          inv(["opportunities", orgId], ["stages", orgId], ["dashboard", orgId]);
          break;
        case "crm_notificacoes":
          inv(["notifications", orgId]);
          break;
        case "crm_followups":
          inv(["followups", orgId]);
          break;
        case "crm_tarefas":
          inv(["tasks", orgId]);
          break;
      }
    };
    return repo.subscribe(orgId, handler);
  }, [orgId, qc]);
}
