import { BRAND } from "@/config/brand";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { SYMBOL_PATH } from "@/components/brand/brand-paths";

/**
 * Composição institucional baseada no PDF da marca:
 *  - anéis concêntricos (pág. 21);
 *  - volume de luz desfocado azul/violeta/ciano (pág. 15);
 *  - curva do símbolo em escala monumental (págs. 3 e 25);
 *  - logotipo branco sobre fundo atmosférico (pág. 25).
 */
function BrandComposition() {
  return (
    <div className="relative hidden h-full overflow-hidden bg-[#0d0b12] lg:block">
      {/* volume de luz (pág. 15) */}
      <div className="absolute left-[18%] top-[14%] h-[62%] w-[70%] rotate-[-18deg] rounded-[50%] bg-[radial-gradient(ellipse_at_35%_40%,#1a0f8f_0%,#360ACF_35%,#7424E7_62%,transparent_75%)] opacity-90 blur-[38px]" />
      <div className="absolute right-[-10%] top-[-8%] h-[55%] w-[55%] rounded-full bg-[radial-gradient(circle,#1AAFE2_0%,transparent_65%)] opacity-50 blur-[60px]" />
      <div className="absolute bottom-[-12%] left-[-6%] h-[45%] w-[45%] rounded-full bg-[radial-gradient(circle,#7424E7_0%,transparent_65%)] opacity-50 blur-[70px]" />

      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 800 900" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <defs>
          <linearGradient id="auth-ring" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#1AAFE2" stopOpacity=".55" />
            <stop offset=".5" stopColor="#360ACF" stopOpacity=".35" />
            <stop offset="1" stopColor="#7424E7" stopOpacity=".55" />
          </linearGradient>
          <linearGradient id="auth-sym" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#1AAFE2" />
            <stop offset=".5" stopColor="#360ACF" />
            <stop offset="1" stopColor="#7424E7" />
          </linearGradient>
          <radialGradient id="auth-fade" cx="50%" cy="45%" r="60%">
            <stop offset=".55" stopColor="#fff" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <mask id="auth-mask">
            <rect width="800" height="900" fill="url(#auth-fade)" />
          </mask>
        </defs>
        {/* anéis concêntricos (pág. 21) */}
        <g mask="url(#auth-mask)" fill="none">
          {[120, 200, 290, 390, 500].map((r, i) => (
            <circle key={r} cx="420" cy="400" r={r} stroke="url(#auth-ring)" strokeWidth={i === 2 ? 1.6 : 1} opacity={0.9 - i * 0.12} />
          ))}
          <circle cx="420" cy="400" r="290" stroke="url(#auth-sym)" strokeWidth="3" strokeDasharray="300 1522" strokeLinecap="round">
            <animate attributeName="stroke-dashoffset" from="0" to="-1822" dur="18s" repeatCount="indefinite" />
          </circle>
        </g>
        {/* curva do símbolo em escala monumental, saindo do quadro */}
        <g transform="translate(470 120) scale(1.9)" opacity=".16">
          <path d={SYMBOL_PATH} fill="url(#auth-sym)" fillRule="evenodd" />
        </g>
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center gap-5">
        <div className="animate-float">
          <BrandLogo size={64} showProduct={false} mono />
        </div>
        <p className="text-[15px] font-medium tracking-wide text-white/80">{BRAND.slogan}.</p>
      </div>

      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between p-10">
        <p className="max-w-xs text-xs text-white/50">{BRAND.description}</p>
        <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-white/40">{BRAND.site}</p>
      </div>
    </div>
  );
}

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid h-full overflow-y-auto bg-background lg:grid-cols-[minmax(440px,1fr)_1.15fr]">
      <div className="flex min-h-full flex-col px-6 py-8 sm:px-12">
        <BrandLogo size={30} />
        <div className="flex flex-1 items-center">
          <div className="mx-auto w-full max-w-[380px] py-10">{children}</div>
        </div>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>© {new Date().getFullYear()} {BRAND.company}</span>
        </div>
      </div>
      <BrandComposition />
    </div>
  );
}
