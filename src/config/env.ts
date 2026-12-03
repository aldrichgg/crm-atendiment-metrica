/**
 * Configuração pública. Apenas variáveis VITE_* chegam ao navegador,
 * e somente valores públicos devem ser definidos com esse prefixo.
 */
export const env = {
  appName: import.meta.env.VITE_APP_NAME ?? "Metrica CRM",
  appEnv: (import.meta.env.VITE_APP_ENV ?? "development") as "development" | "staging" | "production",
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  supabasePublishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined,
};

/** true quando as variáveis do Supabase estão definidas. */
export const isConfigured = !!env.supabaseUrl && !!env.supabasePublishableKey;
