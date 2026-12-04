/**
 * Cliente do gateway seguro (Supabase Edge Function `crm-gateway`).
 *
 * O navegador NUNCA chama o n8n ou a Evolution API diretamente. A Edge Function:
 *  1. valida o JWT do usuário;
 *  2. resolve organização, permissão, conexão e contato no banco;
 *  3. aplica rate limit e idempotência;
 *  4. assina a chamada ao webhook do n8n com N8N_WEBHOOK_SECRET.
 *
 * Contratos documentados em docs/API_CONTRACTS.md.
 */
import { GatewayError, type ApiResponse } from "@/types/api";
import { uid } from "@/lib/utils";
import { supabase } from "./supabase-client";

export type GatewayAction =
  | "send-message"
  | "send-media"
  | "mark-as-read"
  | "takeover"
  | "release-ai"
  | "transfer"
  | "assign"
  | "close-conversation"
  | "reopen-conversation"
  | "create-lead"
  | "update-lead"
  | "update-stage"
  | "register-conversion"
  | "schedule-followup"
  | "cancel-followup"
  | "pause-followup"
  | "reschedule-followup"
  | "summarize-conversation"
  | "update-agent-status"
  | "check-connection"
  | "sync-contact"
  | "invite-user"
  | "get-media"
  | "update-member"
  | "transfer-conversations"
  | "set-organization-status"
  | "create-organization";

const TIMEOUT_MS = 15_000;

export async function callGateway<T>(action: GatewayAction, payload: Record<string, unknown>, orgId: string): Promise<T> {
  const traceId = uid();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const { data, error } = await supabase().functions.invoke<ApiResponse<T>>("crm-gateway", {
      body: { action, organization_id: orgId, payload },
      headers: { "x-trace-id": traceId },
      signal: controller.signal,
    } as Parameters<ReturnType<typeof supabase>["functions"]["invoke"]>[1]);
    if (error) {
      // Respostas não-2xx chegam como erro; o corpo traz o código e a mensagem do servidor.
      const res = (error as { context?: unknown }).context;
      if (res instanceof Response) {
        const body = (await res.json().catch(() => null)) as ApiResponse<T> | null;
        if (body && !body.success && body.error) throw new GatewayError(body.error.code, body.error.message, body.error.trace_id ?? traceId);
      }
      throw new GatewayError("GATEWAY_UNAVAILABLE", "Não foi possível falar com o servidor.", traceId);
    }
    if (!data) throw new GatewayError("EMPTY_RESPONSE", "Resposta vazia do servidor.", traceId);
    if (!data.success) throw new GatewayError(data.error.code, data.error.message, data.error.trace_id ?? traceId);
    return data.data;
  } catch (e) {
    if (e instanceof GatewayError) throw e;
    if ((e as Error).name === "AbortError") throw new GatewayError("TIMEOUT", "O servidor demorou para responder. Verifique antes de tentar novamente.", traceId);
    throw new GatewayError("NETWORK_ERROR", "Falha de rede.", traceId);
  } finally {
    clearTimeout(timer);
  }
}
