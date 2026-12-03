import { describe, expect, it } from "vitest";
import { formatPhone, normalizePhone, phoneMatchKey } from "./phone";

describe("normalizePhone", () => {
  it("remove máscara e adiciona DDI", () => {
    expect(normalizePhone("(12) 99999-8888")).toBe("5512999998888");
  });
  it("remove sufixo de JID da Evolution API", () => {
    expect(normalizePhone("5512999998888@s.whatsapp.net")).toBe("5512999998888");
  });
  it("preserva números internacionais", () => {
    expect(normalizePhone("+1 415 555 0100")).toBe("14155550100");
  });
  it("adiciona nono dígito quando solicitado", () => {
    expect(normalizePhone("551299998888", { addNinthDigit: true })).toBe("5512999998888");
  });
});

describe("phoneMatchKey", () => {
  it("considera iguais números com e sem nono dígito", () => {
    expect(phoneMatchKey("5512999998888")).toBe(phoneMatchKey("551299998888"));
  });
});

describe("formatPhone", () => {
  it("formata celular BR", () => {
    expect(formatPhone("5512999998888")).toBe("+55 (12) 99999-8888");
  });
});
