import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme, type ThemePreference } from "@/app/theme";
import { useSession } from "@/app/session";
import { cn } from "@/lib/utils";

const OPTIONS: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: "dark", label: "Escuro", icon: Moon },
  { value: "light", label: "Claro", icon: Sun },
  { value: "system", label: "Dispositivo", icon: Monitor },
];

export function ThemeSwitcher({ className }: { className?: string }) {
  const { preference, setPreference } = useTheme();
  const { profile } = useSession();
  return (
    <div role="radiogroup" aria-label="Tema" className={cn("inline-flex rounded-sm bg-surface-elevated p-0.5", className)}>
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={preference === o.value}
          title={o.label}
          onClick={(e) => {
            e.preventDefault();
            setPreference(o.value, profile?.id);
          }}
          className={cn(
            "flex h-6 flex-1 items-center justify-center gap-1 rounded-[5px] px-2 text-[11px] text-muted-foreground transition-colors",
            preference === o.value && "bg-surface text-foreground shadow-soft",
          )}
        >
          <o.icon className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{o.label}</span>
        </button>
      ))}
    </div>
  );
}
