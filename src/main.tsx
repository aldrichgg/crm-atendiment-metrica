import React from "react";
import ReactDOM from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { ThemeProvider, useTheme } from "@/app/theme";
import { SessionProvider } from "@/app/session";
import { router } from "@/app/router";
import { UpdateChecker } from "@/app/update-check";
import { TooltipProvider } from "@/components/ui/primitives";
import { isConfigured } from "@/config/env";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: {
    // "Não encontrado" e "sem permissão" não mudam ao repetir.
    queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: (n, e) => n < 1 && !["NOT_FOUND", "FORBIDDEN"].includes((e as { code?: string })?.code ?? "") },
    mutations: { retry: false },
  },
});

function ThemedToaster() {
  const { resolved } = useTheme();
  return (
    <Toaster
      theme={resolved}
      position="bottom-right"
      toastOptions={{ classNames: { toast: "!bg-surface !border-border !text-foreground !rounded-md !shadow-pop", description: "!text-muted-foreground" } }}
    />
  );
}

function MissingConfig() {
  return (
    <div style={{ display: "grid", placeItems: "center", height: "100%", padding: 24, fontFamily: "Inter, system-ui, sans-serif" }}>
      <div style={{ maxWidth: 460 }}>
        <h1 style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Configuração incompleta</h1>
        <p style={{ fontSize: 14, opacity: 0.75 }}>
          Defina <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> nas variáveis de ambiente (arquivo .env local ou painel da Vercel) e gere o build novamente.
        </p>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  !isConfigured ? <MissingConfig /> :
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <SessionProvider>
          <TooltipProvider delayDuration={300}>
            <RouterProvider router={router} />
            <ThemedToaster />
            <UpdateChecker />
          </TooltipProvider>
        </SessionProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
