import {
  differenceInCalendarDays,
  format,
  formatDistanceToNowStrict,
  isThisYear,
  isToday,
  isYesterday,
} from "date-fns";
import { ptBR } from "date-fns/locale";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const brlCompact = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  notation: "compact",
  maximumFractionDigits: 1,
});
const intFmt = new Intl.NumberFormat("pt-BR");

export const money = (v: number) => brl.format(v);
export const moneyCompact = (v: number) => brlCompact.format(v);
export const int = (v: number) => intFmt.format(v);
export const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits).replace(".", ",")}%`;

export function duration(sec: number | null | undefined): string {
  if (sec == null) return "—";
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}min ${Math.round(sec % 60)}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}min`;
}

/** Horário curto para listas: 14:32 / Ontem / seg / 12/03 */
export function listTime(iso: string): string {
  const d = new Date(iso);
  if (isToday(d)) return format(d, "HH:mm");
  if (isYesterday(d)) return "Ontem";
  if (differenceInCalendarDays(new Date(), d) < 7) return format(d, "EEE", { locale: ptBR });
  return format(d, isThisYear(d) ? "dd/MM" : "dd/MM/yy");
}

export function timeOnly(iso: string) {
  return format(new Date(iso), "HH:mm");
}

export function dayLabel(iso: string): string {
  const d = new Date(iso);
  if (isToday(d)) return "Hoje";
  if (isYesterday(d)) return "Ontem";
  return format(d, isThisYear(d) ? "EEEE, d 'de' MMMM" : "d 'de' MMMM 'de' yyyy", { locale: ptBR });
}

export function dateShort(iso?: string | null) {
  if (!iso) return "—";
  return format(new Date(iso), "dd/MM/yyyy");
}

export function dateTime(iso?: string | null) {
  if (!iso) return "—";
  return format(new Date(iso), "dd/MM/yyyy 'às' HH:mm");
}

export function relative(iso?: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  const diff = d.getTime() - Date.now();
  // Diferença de relógio de poucos segundos não deve virar "em 1 segundo".
  if (Math.abs(diff) < 45_000) return "agora";
  const suffix = diff > 0 ? "em " : "há ";
  return suffix + formatDistanceToNowStrict(d, { locale: ptBR });
}

export function since(iso: string) {
  return formatDistanceToNowStrict(new Date(iso), { locale: ptBR });
}
