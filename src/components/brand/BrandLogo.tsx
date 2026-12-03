import { useId } from "react";
import { BRAND } from "@/config/brand";
import { cn } from "@/lib/utils";
import { HORIZONTAL_LAYOUT, SYMBOL_PATH, SYMBOL_VIEWBOX, WORDMARK_PATH, WORDMARK_VIEWBOX } from "./brand-paths";

/** Gradiente institucional aplicado ao símbolo (ciano → azul → violeta, pág. 3). */
function BrandGradient({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={id} x1="0" y1="1" x2="1" y2="0">
        <stop offset="0" stopColor="#1AAFE2" />
        <stop offset="0.5" stopColor="#360ACF" />
        <stop offset="1" stopColor="#7424E7" />
      </linearGradient>
    </defs>
  );
}

interface BrandSymbolProps {
  size?: number;
  /** "gradient" (padrão), "mono" (herda currentColor) ou "white". */
  variant?: "gradient" | "mono" | "white";
  /** @deprecated use variant="white" */
  mono?: boolean;
  className?: string;
  title?: string;
}

/** Símbolo oficial da Metrica IA. Também identifica os agentes de IA. */
export function BrandSymbol({ size = 28, variant, mono, className, title = "Metrica IA" }: BrandSymbolProps) {
  const id = useId().replace(/:/g, "");
  const v = variant ?? (mono ? "white" : "gradient");
  const fill = v === "gradient" ? `url(#mg-${id})` : v === "white" ? "#FFFFFF" : "currentColor";
  return (
    <svg
      role="img"
      aria-label={title}
      viewBox={`0 0 ${SYMBOL_VIEWBOX.w} ${SYMBOL_VIEWBOX.h}`}
      width={size}
      height={(size * SYMBOL_VIEWBOX.h) / SYMBOL_VIEWBOX.w}
      className={cn("shrink-0", className)}
    >
      {v === "gradient" && <BrandGradient id={`mg-${id}`} />}
      <path d={SYMBOL_PATH} fill={fill} fillRule="evenodd" />
    </svg>
  );
}

/** Logotipo tipográfico "metrica ia" (tipografia personalizada, vetorizada do original). */
export function BrandWordmark({ height = 14, className, gradient, style }: { height?: number; className?: string; gradient?: boolean; style?: React.CSSProperties }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      role="img"
      aria-label="metrica ia"
      viewBox={`0 0 ${WORDMARK_VIEWBOX.w} ${WORDMARK_VIEWBOX.h}`}
      height={height}
      width={(height * WORDMARK_VIEWBOX.w) / WORDMARK_VIEWBOX.h}
      className={cn("shrink-0", className)}
      style={style}
    >
      {gradient && (
        <defs>
          <linearGradient id={`wg-${id}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#7424E7" />
            <stop offset="1" stopColor="#360ACF" />
          </linearGradient>
        </defs>
      )}
      <path d={WORDMARK_PATH} fill={gradient ? `url(#wg-${id})` : "currentColor"} fillRule="evenodd" />
    </svg>
  );
}

interface BrandLogoProps {
  /** Altura do símbolo em px. */
  size?: number;
  /** Exibe o selo "CRM" do produto ao lado do logotipo. */
  showProduct?: boolean;
  collapsed?: boolean;
  className?: string;
  mono?: boolean;
}

/**
 * Logotipo horizontal oficial (símbolo + "metrica ia"), com as proporções da pág. 23.
 * Respeita a área de proteção: nenhum elemento encosta no logotipo (gap mínimo do selo).
 */
export function BrandLogo({ size = 28, showProduct = true, collapsed, className, mono }: BrandLogoProps) {
  if (collapsed) return <BrandSymbol size={size} variant={mono ? "white" : "gradient"} className={className} />;
  const wordH = size * HORIZONTAL_LAYOUT.wordmarkHeight;
  return (
    <span className={cn("inline-flex items-center", className)} aria-label={showProduct ? BRAND.product : BRAND.company}>
      <BrandSymbol size={size} variant={mono ? "white" : "gradient"} title="" />
      <BrandWordmark height={wordH} className={cn(mono && "text-white")} style={{ marginLeft: size * HORIZONTAL_LAYOUT.gap }} />
      {showProduct && (
        <span className="ml-2.5 rounded-[5px] border border-primary/30 bg-primary/10 px-1.5 py-px text-[10px] font-bold uppercase leading-4 tracking-[0.12em] text-primary dark:text-[#b48af7]">
          CRM
        </span>
      )}
    </span>
  );
}
