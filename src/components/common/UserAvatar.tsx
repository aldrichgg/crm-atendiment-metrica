import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/primitives";
import { BrandSymbol } from "@/components/brand/BrandLogo";
import { avatarTone, cn, initials } from "@/lib/utils";
import type { Availability } from "@/types/domain";

const SIZES = { xs: "h-5 w-5 text-[9px]", sm: "h-7 w-7 text-[10px]", md: "h-9 w-9 text-xs", lg: "h-11 w-11 text-sm", xl: "h-16 w-16 text-lg" };
const DOT = { xs: "h-1.5 w-1.5", sm: "h-2 w-2", md: "h-2.5 w-2.5", lg: "h-3 w-3", xl: "h-3.5 w-3.5" };
const AV_COLOR: Record<Availability, string> = { online: "bg-success", away: "bg-warning", busy: "bg-danger", offline: "bg-muted-foreground/50" };

export function UserAvatar({
  name,
  src,
  size = "md",
  availability,
  className,
}: {
  name: string;
  src?: string | null;
  size?: keyof typeof SIZES;
  availability?: Availability;
  className?: string;
}) {
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <Avatar className={SIZES[size]}>
        {src && <AvatarImage src={src} alt={name} className="object-cover" />}
        <AvatarFallback className={avatarTone(name)}>{initials(name)}</AvatarFallback>
      </Avatar>
      {availability && <span className={cn("absolute bottom-0 right-0 rounded-full ring-2 ring-surface", DOT[size], AV_COLOR[availability])} />}
    </span>
  );
}

/** Avatar de agente de IA — usa o símbolo da Metrica IA. */
export function AgentAvatar({ size = 28, className, pulse }: { size?: number; className?: string; pulse?: boolean }) {
  return (
    <span className={cn("relative inline-flex shrink-0 rounded-[30%]", pulse && "animate-pulse-ring", className)}>
      <BrandSymbol size={size} />
    </span>
  );
}

export const AVAILABILITY_LABEL: Record<Availability, string> = { online: "Online", away: "Ausente", busy: "Ocupado", offline: "Offline" };
