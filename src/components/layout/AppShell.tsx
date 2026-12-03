import { useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useSession } from "@/app/session";
import { useRealtimeSync } from "@/hooks/use-realtime";
import { useHotkey, useLocalState } from "@/hooks/use-local-state";
import { BrandSymbol } from "@/components/brand/BrandLogo";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { CommandPalette } from "./CommandPalette";

export function FullScreenLoader({ label = "Carregando" }: { label?: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 bg-background">
      <div className="relative">
        <BrandSymbol size={40} className="animate-pulse" />
        <div className="absolute -inset-3 -z-10 rounded-full bg-brand-gradient opacity-30 blur-xl" />
      </div>
      <p className="text-xs text-muted-foreground">{label}…</p>
    </div>
  );
}

export function AppShell() {
  const { status, orgId, org } = useSession();
  const location = useLocation();
  const [collapsed, setCollapsed] = useLocalState("metrica.sidebar.collapsed", false);
  const [mobileNav, setMobileNav] = useState(false);
  const [search, setSearch] = useState(false);
  useRealtimeSync(org ? orgId : null);
  useHotkey("k", (e) => {
    e.preventDefault();
    setSearch((v) => !v);
  }, { meta: true });

  if (status === "loading") return <FullScreenLoader />;
  if (status === "signed_out") return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!org) return <Navigate to="/select-organization" replace />;
  if (org.status === "suspended") return <Navigate to="/unauthorized?reason=suspended" replace />;

  return (
    <div className="flex h-full overflow-hidden">
      <div className="hidden md:block">
        <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
      </div>
      <DialogPrimitive.Root open={mobileNav} onOpenChange={setMobileNav}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 md:hidden" />
          <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 md:hidden" aria-describedby={undefined}>
            <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
            <Sidebar collapsed={false} onNavigate={() => setMobileNav(false)} />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
      <div className="flex min-w-0 flex-1 flex-col">
        <Header onOpenSearch={() => setSearch(true)} onOpenMobileNav={() => setMobileNav(true)} />
        <main className="min-h-0 flex-1 overflow-hidden">
          <Outlet />
        </main>
      </div>
      <CommandPalette open={search} onOpenChange={setSearch} />
    </div>
  );
}

/** Container de página com rolagem própria (as telas de atendimento/kanban gerenciam a sua). */
export function ScrollPage({ children }: { children: React.ReactNode }) {
  return <div className="h-full overflow-y-auto">{children}</div>;
}
