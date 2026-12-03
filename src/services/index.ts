import { liveRepository } from "./live/live-repository";
import type { CrmRepository } from "./repository";

/** Acesso a dados: Supabase (RLS) + Edge Function crm-gateway. */
export const repo: CrmRepository = liveRepository;

export * from "./repository";
