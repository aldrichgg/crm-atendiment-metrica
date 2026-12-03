/**
 * Normalização de telefones para o padrão usado pela Evolution API
 * (dígitos E.164 sem "+", ex.: 5512999999999).
 *
 * Regras:
 *  - Remove tudo que não for dígito e o sufixo de JID (@s.whatsapp.net / @c.us).
 *  - Números brasileiros com 10/11 dígitos (DDD + número) recebem o DDI 55.
 *  - Celulares BR com 8 dígitos após o DDD recebem o nono dígito apenas se
 *    `addNinthDigit` for verdadeiro (o WhatsApp ainda devolve JIDs antigos sem o 9,
 *    então por padrão preservamos o que veio do provedor).
 */
export function normalizePhone(raw: string, opts: { defaultCountry?: string; addNinthDigit?: boolean } = {}): string {
  const country = opts.defaultCountry ?? "55";
  const trimmed = raw.trim();
  // "+" ou "00" indicam número já internacional: não aplicar o DDI padrão.
  const explicitInternational = trimmed.startsWith("+") || trimmed.startsWith("00");
  let digits = trimmed.replace(/@.*$/, "").replace(/\D/g, "");
  if (!digits) return "";
  digits = digits.replace(/^0+/, "");

  if (!explicitInternational && country === "55" && (digits.length === 10 || digits.length === 11)) {
    digits = "55" + digits;
  }
  if (opts.addNinthDigit && digits.startsWith("55") && digits.length === 12) {
    const ddd = digits.slice(2, 4);
    const rest = digits.slice(4);
    if (/^[6-9]/.test(rest)) digits = `55${ddd}9${rest}`;
  }
  return digits;
}

/** Formata para exibição: +55 (12) 99999-9999 */
export function formatPhone(e164: string): string {
  const d = e164.replace(/\D/g, "");
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) {
    const ddd = d.slice(2, 4);
    const num = d.slice(4);
    const split = num.length === 9 ? 5 : 4;
    return `+55 (${ddd}) ${num.slice(0, split)}-${num.slice(split)}`;
  }
  return d ? `+${d}` : "";
}

/** Chave de comparação para detecção de duplicidade (ignora o nono dígito). */
export function phoneMatchKey(e164: string): string {
  const d = normalizePhone(e164);
  if (d.startsWith("55") && d.length === 13 && d[4] === "9") return d.slice(0, 4) + d.slice(5);
  return d;
}
