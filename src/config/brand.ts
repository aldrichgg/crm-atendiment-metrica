/**
 * Marca Metrica IA.
 *
 * O logotipo oficial foi extraído de "METRICA IA APRESENTAÇÃO.pdf" (págs. 3, 11,
 * 13, 17 e 23) e vetorizado em src/components/brand/brand-paths.ts. Os componentes
 * BrandSymbol / BrandWordmark / BrandLogo renderizam esses vetores inline, então
 * acompanham o tema claro/escuro.
 *
 * Arquivos estáticos (e-mails, favicon, exportação PDF, materiais externos):
 *   public/brand/metrica-symbol.svg               símbolo com gradiente institucional
 *   public/brand/metrica-symbol-white.svg         monocromático branco
 *   public/brand/metrica-symbol-dark.svg          monocromático escuro (#17141C)
 *   public/brand/metrica-logo-horizontal.svg      símbolo + logotipo (fundo claro)
 *   public/brand/metrica-logo-horizontal-white.svg versão branca (fundo colorido/escuro)
 *   public/brand/favicon.svg                      símbolo sobre fundo #17141C
 *
 * Se a Metrica IA tiver o arquivo vetorial original (AI/SVG), substitua os paths
 * em brand-paths.ts por ele — o PDF contém apenas imagens rasterizadas.
 */
export const BRAND_ASSETS = {
  symbol: "/brand/metrica-symbol.svg",
  symbolWhite: "/brand/metrica-symbol-white.svg",
  symbolDark: "/brand/metrica-symbol-dark.svg",
  horizontal: "/brand/metrica-logo-horizontal.svg",
  horizontalWhite: "/brand/metrica-logo-horizontal-white.svg",
  favicon: "/brand/favicon.svg",
} as const;

export const BRAND = {
  company: "Metrica IA",
  product: "Metrica CRM",
  slogan: "Automatizando sua vida",
  description: "Plataforma inteligente de CRM, atendimento e automação comercial.",
  site: "metricaia.com.br",
};
