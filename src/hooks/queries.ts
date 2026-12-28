/**
 * Hooks de consulta. Toda chave inclui o orgId — o cache nunca mistura organizações.
 */
import { useRef } from "react";
import { useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { toast } from "sonner";
import { useSession } from "@/app/session";
import { repo, type ContactQuery, type InboxFilters } from "@/services";
import type { DateRange } from "@/services/analytics";
import { GatewayError } from "@/types/api";

export const qk = {
  team: (o: string) => ["team", o] as const,
  departments: (o: string) => ["departments", o] as const,
  tags: (o: string) => ["tags", o] as const,
  connections: (o: string) => ["connections", o] as const,
  quickReplies: (o: string) => ["quickReplies", o] as const,
  integrations: (o: string) => ["integrations", o] as const,
  conversations: (o: string, f?: InboxFilters) => (f ? (["conversations", o, f] as const) : (["conversations", o] as const)),
  conversation: (o: string, id: string) => ["conversation", o, id] as const,
  // Prefixo "conversation": o Realtime de conversas também atualiza o histórico.
  handlingEvents: (o: string, id: string) => ["conversation", o, id, "handling"] as const,
  messages: (o: string, id: string) => ["messages", o, id] as const,
  contacts: (o: string, q?: ContactQuery) => (q ? (["contacts", o, q] as const) : (["contacts", o] as const)),
  contact: (o: string, id: string) => ["contact", o, id] as const,
  pipelines: (o: string) => ["pipelines", o] as const,
  stages: (o: string, p: string) => ["stages", o, p] as const,
  opportunities: (o: string, p: string) => ["opportunities", o, p] as const,
  tasks: (o: string) => ["tasks", o] as const,
  followups: (o: string) => ["followups", o] as const,
  agents: (o: string) => ["agents", o] as const,
  automations: (o: string) => ["automations", o] as const,
  dashboard: (o: string, r: DateRange) => ["dashboard", o, r] as const,
  notifications: (o: string) => ["notifications", o] as const,
};

function useOrg() {
  const { ctx } = useSession();
  return { ctx, o: ctx.orgId, enabled: !!ctx.orgId };
}

export const useTeam = () => {
  const { ctx, o, enabled } = useOrg();
  return useQuery({ queryKey: qk.team(o), queryFn: () => repo.listTeam(ctx), enabled, staleTime: 60_000 });
};
const MEDIA_TYPES = new Set(["image", "audio", "video", "document"]);

/**
 * Link temporário da mídia de uma mensagem (bucket privado). Na 1ª vez o servidor baixa
 * o arquivo do WhatsApp; depois só assina. O link vale 1 h; renovamos antes de expirar.
 */
export const useMessageMedia = (m: { id: string; message_type: string; media_url?: string | null; media_path?: string | null; external_message_id?: string | null }) => {
  const { ctx, o, enabled } = useOrg();
  const wanted = MEDIA_TYPES.has(m.message_type) && !m.media_url && (!!m.media_path || !!m.external_message_id);
  return useQuery({
    queryKey: ["media", o, m.id],
    queryFn: () => repo.getMediaLink(ctx, m.id),
    enabled: enabled && wanted,
    staleTime: 50 * 60_000,
    gcTime: 55 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
};

export const useDepartments = () => {
  const { ctx, o, enabled } = useOrg();
  return useQuery({ queryKey: qk.departments(o), queryFn: () => repo.listDepartments(ctx), enabled, staleTime: 60_000 });
};
export const useTags = () => {
  const { ctx, o, enabled } = useOrg();
  return useQuery({ queryKey: qk.tags(o), queryFn: () => repo.listTags(ctx), enabled, staleTime: 60_000 });
};
export const useConnections = () => {
  const { ctx, o, enabled } = useOrg();
  return useQuery({ queryKey: qk.connections(o), queryFn: () => repo.listConnections(ctx), enabled });
};
export const useQuickReplies = () => {
  const { ctx, o, enabled } = useOrg();
  return useQuery({ queryKey: qk.quickReplies(o), queryFn: () => repo.listQuickReplies(ctx), enabled, staleTime: 5 * 60_000 });
};
export const useIntegrations = () => {
  const { ctx, o, enabled } = useOrg();
  return useQuery({ queryKey: qk.integrations(o), queryFn: () => repo.listIntegrations(ctx), enabled });
};
export const usePipelines = () => {
  const { ctx, o, enabled } = useOrg();
  return useQuery({ queryKey: qk.pipelines(o), queryFn: () => repo.listPipelines(ctx), enabled, staleTime: 60_000 });
};
export const useStages = (pipelineId?: string) => {
  const { ctx, o, enabled } = useOrg();
  return useQuery({ queryKey: qk.stages(o, pipelineId ?? ""), queryFn: () => repo.listStages(ctx, pipelineId!), enabled: enabled && !!pipelineId });
};
export const useTasks = () => {
  const { ctx, o, enabled } = useOrg();
  return useQuery({ queryKey: qk.tasks(o), queryFn: () => repo.listTasks(ctx), enabled });
};
export const useFollowups = () => {
  const { ctx, o, enabled } = useOrg();
  return useQuery({ queryKey: qk.followups(o), queryFn: () => repo.listFollowups(ctx), enabled });
};
export const useAgents = () => {
  const { ctx, o, enabled } = useOrg();
  return useQuery({ queryKey: qk.agents(o), queryFn: () => repo.listAgents(ctx), enabled });
};
export const useAutomations = () => {
  const { ctx, o, enabled } = useOrg();
  return useQuery({ queryKey: qk.automations(o), queryFn: () => repo.listAutomations(ctx), enabled });
};
export const useNotifications = () => {
  const { ctx, o, enabled } = useOrg();
  return useQuery({ queryKey: qk.notifications(o), queryFn: () => repo.listNotifications(ctx), enabled });
};
export const useContact = (id?: string) => {
  const { ctx, o, enabled } = useOrg();
  return useQuery({ queryKey: qk.contact(o, id ?? ""), queryFn: () => repo.getContact(ctx, id!), enabled: enabled && !!id });
};

export function errorMessage(e: unknown) {
  if (e instanceof GatewayError) return e.message;
  return (e as Error)?.message ?? "Erro inesperado.";
}

/**
 * Mutação padronizada: feedback visual de sucesso/erro e invalidação de
 * consultas relacionadas. Sem retentativas automáticas — evita duplicar envios.
 */
export function useAction<TArgs, TResult = unknown>(
  fn: (args: TArgs) => Promise<TResult>,
  opts: {
    success?: string | ((r: TResult, a: TArgs) => string);
    invalidate?: QueryKey[];
    onSuccess?: (r: TResult, a: TArgs) => void;
    onError?: (e: unknown, a: TArgs) => void;
    /** Ignora novos disparos enquanto um está em andamento (clique duplo). */
    exclusive?: boolean;
  } = {},
) {
  const qc = useQueryClient();
  const busy = useRef(false);
  const m = useMutation({
    mutationFn: fn,
    retry: false,
    onSuccess: (r, a) => {
      opts.invalidate?.forEach((key) => qc.invalidateQueries({ queryKey: key }));
      if (opts.success) toast.success(typeof opts.success === "function" ? opts.success(r, a) : opts.success);
      opts.onSuccess?.(r, a);
    },
    onError: (e, a) => {
      const ge = e instanceof GatewayError ? e : null;
      toast.error(errorMessage(e), { description: ge?.trace_id ? `Rastreio: ${ge.trace_id}` : undefined });
      opts.onError?.(e, a);
    },
    onSettled: () => {
      busy.current = false;
    },
  });
  if (!opts.exclusive) return m;
  return {
    ...m,
    mutate: ((...args: Parameters<typeof m.mutate>) => {
      if (busy.current) return;
      busy.current = true;
      m.mutate(...args);
    }) as typeof m.mutate,
  };
}
