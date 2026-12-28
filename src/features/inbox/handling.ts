import type { HandlingEvent, HandlingMode } from "@/types/domain";

export const HANDLING_TITLE: Record<Exclude<HandlingMode, "ai">, string> = {
  human: "Atendimento humano ativo — IA pausada",
  unassigned: "IA pausada — aguardando um atendente",
};

/** Texto de uma mudança de responsabilidade, com os nomes resolvidos por quem chama. */
export function describeHandlingEvent(e: HandlingEvent, nameOf: (userId?: string | null) => string): string {
  const actor = e.actor_type === "ai" ? "A IA" : e.actor_type === "system" ? "Sistema" : nameOf(e.actor_id);
  const to = e.to_state?.assigned_user_id;
  switch (e.type) {
    case "takeover":
      return `${actor} assumiu o atendimento. IA desativada.`;
    case "release_ai":
      return `${actor} reativou a IA.`;
    case "ai_handoff":
      return `${actor} encaminhou para ${to ? nameOf(to) : "a equipe"}. IA desativada.`;
    default:
      return `${actor} transferiu para ${to ? nameOf(to) : "a fila"}.${e.from_state?.handling_mode === "ai" ? " IA desativada." : ""}`;
  }
}

/** Evento que tirou a conversa da IA pela última vez (events: do mais novo para o mais antigo). */
export function aiDisabledEvent(events: HandlingEvent[]): HandlingEvent | undefined {
  const release = events.findIndex((e) => e.type === "release_ai");
  const current = release === -1 ? events : events.slice(0, release);
  return current[current.length - 1];
}
