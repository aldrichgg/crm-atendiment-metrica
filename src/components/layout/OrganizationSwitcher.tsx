import { Check, ChevronsUpDown, Shield } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useSession } from "@/app/session";
import { ROLE_LABEL } from "@/config/permissions";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { avatarTone, cn, initials } from "@/lib/utils";

export function OrgMark({ name, size = 28 }: { name: string; size?: number }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-[8px] text-[11px] font-bold", avatarTone(name))} style={{ width: size, height: size }}>
      {initials(name)}
    </span>
  );
}

export function OrganizationSwitcher({ collapsed }: { collapsed?: boolean }) {
  const { org, organizations, switchOrg, profile } = useSession();
  const navigate = useNavigate();
  if (!org) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "flex w-full items-center gap-2.5 rounded-sm border border-border bg-surface/60 p-1.5 text-left transition-colors hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          collapsed && "justify-center border-transparent bg-transparent p-1",
        )}
        aria-label="Alterar organização"
      >
        <OrgMark name={org.name} />
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold">{org.name}</span>
              <span className="block truncate text-[11px] text-muted-foreground">{ROLE_LABEL[org.role]}</span>
            </span>
            <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Organizações</DropdownMenuLabel>
        {organizations.map((o) => (
          <DropdownMenuItem
            key={o.id}
            onSelect={() => {
              if (o.id === org.id) return;
              switchOrg(o.id);
              navigate("/app/inbox");
            }}
          >
            <OrgMark name={o.name} size={22} />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{o.name}</span>
              <span className="block text-[11px] text-muted-foreground">{ROLE_LABEL[o.role]}</span>
            </span>
            {o.id === org.id && <Check className="!text-primary" />}
          </DropdownMenuItem>
        ))}
        {profile?.is_platform_admin && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate("/admin/dashboard")}>
              <Shield />
              Painel Metrica IA
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
