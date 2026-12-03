import { NavLink, useNavigate } from "react-router-dom";
import { LogOut, PanelLeftClose, PanelLeftOpen, Settings2, Shield } from "lucide-react";
import { useSession } from "@/app/session";
import { NAVIGATION } from "@/config/navigation";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { UserAvatar, AVAILABILITY_LABEL } from "@/components/common/UserAvatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { useFollowups, useTasks, useTeam } from "@/hooks/queries";
import { useQuery } from "@tanstack/react-query";
import { repo } from "@/services";
import { OrganizationSwitcher } from "./OrganizationSwitcher";
import { ThemeSwitcher } from "./ThemeSwitcher";

function useBadges() {
  const { ctx } = useSession();
  const inbox = useQuery({
    queryKey: ["conversations", ctx.orgId, { tab: "all" }],
    queryFn: () => repo.listConversations(ctx, { tab: "all" }),
    enabled: !!ctx.orgId,
  });
  const tasks = useTasks();
  const followups = useFollowups();
  const now = new Date().toISOString();
  return {
    inbox: inbox.data?.items.filter((c) => c.unread_count > 0).length ?? 0,
    tasks: tasks.data?.filter((t) => t.status === "pending" && t.due_at < now).length ?? 0,
    followups: followups.data?.filter((f) => f.status === "pending").length ?? 0,
  };
}

export function Sidebar({ collapsed, onToggle, onNavigate }: { collapsed: boolean; onToggle?: () => void; onNavigate?: () => void }) {
  const { can, profile, role, signOut, ctx } = useSession();
  const navigate = useNavigate();
  const badges = useBadges();
  const team = useTeam();
  const me = team.data?.find((m) => m.user_id === ctx.userId);

  return (
    <aside className={cn("flex h-full flex-col border-r border-border bg-sidebar transition-[width] duration-200", collapsed ? "w-[60px]" : "w-[248px]")}>
      <div className={cn("flex h-14 items-center gap-2 px-3", collapsed && "justify-center px-0")}>
        <BrandLogo size={22} collapsed={collapsed} />
        {!collapsed && onToggle && (
          <button onClick={onToggle} className="ml-auto rounded-sm p-1.5 text-muted-foreground hover:bg-surface-elevated hover:text-foreground" aria-label="Recolher menu">
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className={cn("px-3 pb-2", collapsed && "px-2")}>
        <OrganizationSwitcher collapsed={collapsed} />
      </div>

      <nav className="flex-1 overflow-y-auto px-2 pb-3" aria-label="Navegação principal">
        {NAVIGATION.map((section) => {
          const items = section.items.filter((i) => !i.permission || can(i.permission));
          if (!items.length) return null;
          return (
            <div key={section.label} className="mt-3">
              {!collapsed ? (
                <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">{section.label}</div>
              ) : (
                <div className="mx-auto mb-1 h-px w-6 bg-border" />
              )}
              <ul className="space-y-px">
                {items.map((item) => {
                  const count = item.badgeKey ? badges[item.badgeKey] : 0;
                  const link = (
                    <NavLink
                      to={item.to}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cn(
                          "group relative flex h-8 items-center gap-2.5 rounded-sm px-2 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-surface-elevated hover:text-foreground",
                          isActive && "bg-selected text-foreground",
                          collapsed && "justify-center px-0",
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && <span className="absolute left-0 top-1.5 h-5 w-[3px] rounded-r-full bg-brand-gradient" />}
                          <item.icon className={cn("h-4 w-4 shrink-0", isActive && "text-primary dark:text-[#b48af7]")} />
                          {!collapsed && <span className="truncate">{item.label}</span>}
                          {count > 0 &&
                            (collapsed ? (
                              <span className="absolute right-2 top-1.5 h-1.5 w-1.5 rounded-full bg-accent" />
                            ) : (
                              <span className={cn("num ml-auto rounded-full px-1.5 text-[10px] font-semibold leading-4", item.badgeKey === "tasks" ? "bg-danger/15 text-danger" : "bg-accent/15 text-accent")}>
                                {count}
                              </span>
                            ))}
                        </>
                      )}
                    </NavLink>
                  );
                  return (
                    <li key={item.to}>
                      {collapsed ? (
                        <Tooltip content={item.label} side="right">
                          {link}
                        </Tooltip>
                      ) : (
                        link
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className={cn("border-t border-border p-2", collapsed && "flex flex-col items-center gap-2")}>
        {collapsed && onToggle && (
          <button onClick={onToggle} className="rounded-sm p-1.5 text-muted-foreground hover:bg-surface-elevated hover:text-foreground" aria-label="Expandir menu">
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger className={cn("flex w-full items-center gap-2.5 rounded-sm p-1.5 text-left hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", collapsed && "w-auto")}>
            <UserAvatar name={profile?.full_name ?? "?"} size="sm" availability={me?.availability ?? "online"} />
            {!collapsed && (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">{profile?.full_name}</span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {profile?.job_title} · {AVAILABILITY_LABEL[me?.availability ?? "online"]}
                </span>
              </span>
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-60">
            <DropdownMenuLabel>{profile?.email}</DropdownMenuLabel>
            <div className="px-2 pb-2">
              <ThemeSwitcher className="w-full" />
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate("/app/settings?tab=preferences")}>
              <Settings2 /> Preferências
            </DropdownMenuItem>
            {profile?.is_platform_admin && (
              <DropdownMenuItem onSelect={() => navigate("/admin/dashboard")}>
                <Shield /> Painel Metrica IA
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onSelect={() => void signOut().then(() => navigate("/login"))}>
              <LogOut /> Sair
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {!collapsed && role === "superadmin" && <p className="mt-1 px-2 text-[10px] text-warning">Acesso excepcional · auditado</p>}
      </div>
    </aside>
  );
}
