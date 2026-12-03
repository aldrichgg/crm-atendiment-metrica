import { Link, useLocation, useNavigate } from "react-router-dom";
import { ChevronRight, CircleDot, Menu, Plus, Search, UserPlus, CalendarPlus, ListPlus } from "lucide-react";
import { useSession } from "@/app/session";
import { ROUTE_LABELS } from "@/config/navigation";
import { Button } from "@/components/ui/button";
import { Kbd, Tooltip } from "@/components/ui/primitives";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useConnections } from "@/hooks/queries";
import { INTEGRATION_STATUS } from "@/components/common/StatusBadge";
import { cn } from "@/lib/utils";
import { NotificationCenter } from "./NotificationCenter";

function Breadcrumbs() {
  const { pathname } = useLocation();
  const { org } = useSession();
  const base = "/" + pathname.split("/").slice(1, 3).join("/");
  const label = ROUTE_LABELS[base];
  const hasDetail = pathname.split("/").length > 3;
  return (
    <nav aria-label="Trilha" className="flex min-w-0 items-center gap-1 text-[13px]">
      <span className="hidden truncate text-muted-foreground sm:inline">{org?.name}</span>
      {label && (
        <>
          <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground/60 sm:block" />
          <Link to={base} className={cn("truncate", hasDetail ? "text-muted-foreground hover:text-foreground" : "font-medium")}>
            {label}
          </Link>
        </>
      )}
      {hasDetail && (
        <>
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
          <span className="truncate font-medium">Detalhes</span>
        </>
      )}
    </nav>
  );
}

function ConnectionIndicator() {
  const { data } = useConnections();
  if (!data?.length) return null;
  const worst = data.find((c) => c.status === "error") ?? data.find((c) => c.status !== "connected") ?? data[0]!;
  const meta = INTEGRATION_STATUS[worst.status];
  return (
    <Tooltip
      content={
        <div className="space-y-1">
          {data.map((c) => (
            <div key={c.id} className="flex items-center gap-2">
              <span className={cn("h-1.5 w-1.5 rounded-full", INTEGRATION_STATUS[c.status].dot)} />
              {c.name}: {INTEGRATION_STATUS[c.status].label}
            </div>
          ))}
        </div>
      }
    >
      <Link to="/app/integrations" className="hidden items-center gap-1.5 rounded-sm border border-border px-2 py-1 text-[11px] text-muted-foreground hover:bg-surface-elevated lg:flex">
        <CircleDot className={cn("h-3 w-3", worst.status === "connected" ? "text-success" : worst.status === "error" ? "text-danger" : "text-muted-foreground")} />
        WhatsApp · {meta.label}
      </Link>
    </Tooltip>
  );
}

export function Header({ onOpenSearch, onOpenMobileNav }: { onOpenSearch: () => void; onOpenMobileNav: () => void }) {
  const { can } = useSession();
  const navigate = useNavigate();
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-background/80 px-3 backdrop-blur md:px-4">
      <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={onOpenMobileNav} aria-label="Abrir menu">
        <Menu />
      </Button>
      <Breadcrumbs />
      <div className="ml-auto flex items-center gap-1.5">
        <ConnectionIndicator />
        <button
          onClick={onOpenSearch}
          className="flex h-8 items-center gap-2 rounded-sm border border-border bg-surface px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-surface-elevated md:w-56"
          aria-label="Busca global"
        >
          <Search className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Buscar…</span>
          <Kbd className="ml-auto hidden md:inline-flex">Ctrl K</Kbd>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="Ações rápidas">
              <Plus />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {can("contacts.edit") && (
              <DropdownMenuItem onSelect={() => navigate("/app/contacts?new=1")}>
                <UserPlus /> Novo contato
              </DropdownMenuItem>
            )}
            {can("tasks.manage") && (
              <DropdownMenuItem onSelect={() => navigate("/app/tasks?new=1")}>
                <ListPlus /> Nova tarefa
              </DropdownMenuItem>
            )}
            {can("followups.manage") && (
              <DropdownMenuItem onSelect={() => navigate("/app/followups?new=1")}>
                <CalendarPlus /> Agendar follow-up
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <NotificationCenter />
      </div>
    </header>
  );
}
