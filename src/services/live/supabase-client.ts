import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/config/env";

let client: SupabaseClient | null = null;

/**
 * Fragmento da URL no carregamento da página, antes de o cliente consumi-lo.
 * Links de convite e de recuperação chegam com "#access_token=…&type=invite" ou "#error=…".
 */
export const initialUrlHash = typeof window !== "undefined" ? window.location.hash : "";

/**
 * Cliente Supabase com a chave PUBLICÁVEL. Todo acesso é limitado por RLS.
 * A service role key NUNCA é usada no navegador.
 */
export function supabase(): SupabaseClient {
  if (!env.supabaseUrl || !env.supabasePublishableKey) {
    throw new Error("Supabase não configurado: defina VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY.");
  }
  client ??= createClient(env.supabaseUrl, env.supabasePublishableKey, {
    auth: { persistSession: true, autoRefreshToken: true },
    realtime: { params: { eventsPerSecond: 10 } },
  });
  return client;
}
