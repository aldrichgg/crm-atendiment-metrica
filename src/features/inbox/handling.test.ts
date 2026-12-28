import { describe, expect, it } from "vitest";
import type { HandlingEvent } from "@/types/domain";
import { aiDisabledEvent, describeHandlingEvent } from "./handling";

const ev = (id: string, type: string, extra: Partial<HandlingEvent> = {}): HandlingEvent => ({ id, type, actor_type: "user", actor_id: "u1", created_at: "2026-12-28T12:00:00Z", ...extra });
const nameOf = (id?: string | null) => (id === "u1" ? "Ana" : id === "u2" ? "Bia" : "Atendente");

describe("histórico de responsabilidade", () => {
  it("descreve quem assumiu, reativou e recebeu o atendimento", () => {
    expect(describeHandlingEvent(ev("1", "takeover"), nameOf)).toBe("Ana assumiu o atendimento. IA desativada.");
    expect(describeHandlingEvent(ev("2", "release_ai"), nameOf)).toBe("Ana reativou a IA.");
    expect(describeHandlingEvent(ev("3", "ai_handoff", { actor_type: "ai", actor_id: null, to_state: { assigned_user_id: null } }), nameOf)).toBe("A IA encaminhou para a equipe. IA desativada.");
    expect(describeHandlingEvent(ev("4", "transfer", { from_state: { handling_mode: "ai" }, to_state: { assigned_user_id: "u2" } }), nameOf)).toBe("Ana transferiu para Bia. IA desativada.");
  });
  it("acha quando a IA foi desativada no ciclo atual, ignorando ciclos anteriores", () => {
    expect(aiDisabledEvent([ev("c", "transfer"), ev("b", "takeover"), ev("a", "release_ai"), ev("0", "takeover")])?.id).toBe("b");
    expect(aiDisabledEvent([ev("a", "release_ai"), ev("0", "takeover")])).toBeUndefined();
    expect(aiDisabledEvent([])).toBeUndefined();
  });
});
