import { describe, expect, it } from "vitest";
import {
  approveTemplate,
  renderTemplate,
  validateTemplate,
  type MessageTemplate,
} from "./messageTemplates";

const base: MessageTemplate = {
  id: "tpl-1",
  tenantId: "tenant-a",
  channel: "whatsapp",
  name: "Lembrete de reunião",
  body: "Olá, {{nome}}! Sua reunião com {{agente}} é {{data}} às {{horario}}.",
  status: "draft",
  authorId: "user-autor",
};

describe("N44 templates anti-PII", () => {
  it("template limpo valida e aprova com quatro olhos", () => {
    expect(validateTemplate(base).ok).toBe(true);
    const approved = approveTemplate(base, "user-aprovador");
    expect(approved.status).toBe("approved");
  });

  it("autor não aprova o próprio template", () => {
    expect(() => approveTemplate(base, "user-autor")).toThrowError(
      /não pode ser quem escreveu/,
    );
  });

  it("PII literal no corpo bloqueia validação e aprovação", () => {
    const dirty = { ...base, body: "Olá {{nome}}, seu CPF 123.456.789-09 foi confirmado." };
    const v = validateTemplate(dirty);
    expect(v.ok).toBe(false);
    expect(v.findings.map((f) => f.code)).toContain("PII_CPF");
    expect(() => approveTemplate(dirty, "user-aprovador")).toThrowError(/não pode ser aprovado/);
  });

  it("variável sensível e variável fora da allowlist são rejeitadas", () => {
    const v = validateTemplate({ ...base, body: "Oi {{nome}}, senha {{senha}} e {{apelido}}." });
    expect(v.findings).toContainEqual({ code: "VAR_FORBIDDEN", variable: "senha" });
    expect(v.findings).toContainEqual({ code: "VAR_NOT_ALLOWED", variable: "apelido" });
  });

  it("render só de aprovado, com todos os valores", () => {
    expect(() =>
      renderTemplate(base, { nome: "Ana", agente: "Lena", data: "amanhã", horario: "10h" }),
    ).toThrowError(/Só template aprovado/);
    const approved = approveTemplate(base, "user-aprovador");
    const out = renderTemplate(approved, {
      nome: "Ana", agente: "Lena", data: "amanhã", horario: "10h",
    });
    expect(out.text).toBe("Olá, Ana! Sua reunião com Lena é amanhã às 10h.");
    expect(out.audit.variablesUsed).toEqual(["nome", "agente", "data", "horario"]);
    expect(JSON.stringify(out.audit)).not.toContain("Ana");
  });

  it("valor ausente, extra ou com PII falha fechado", () => {
    const approved = approveTemplate(base, "user-aprovador");
    expect(() => renderTemplate(approved, { nome: "Ana" })).toThrowError(/Falta o valor/);
    expect(() =>
      renderTemplate(approved, {
        nome: "Ana", agente: "Lena", data: "amanhã", horario: "10h", cidade: "RP",
      }),
    ).toThrowError(/não é usado/);
    expect(() =>
      renderTemplate(approved, {
        nome: "ana@exemplo.com", agente: "Lena", data: "amanhã", horario: "10h",
      }),
    ).toThrowError(/dado pessoal/);
  });

  it("link precisa ser https", () => {
    const tpl = approveTemplate(
      { ...base, body: "Oi {{nome}}, acesse {{link}}" },
      "user-aprovador",
    );
    expect(() =>
      renderTemplate(tpl, { nome: "Ana", link: "javascript:alert(1)" }),
    ).toThrowError(/https/);
    expect(
      renderTemplate(tpl, { nome: "Ana", link: "https://exemplo.com/agenda" }).text,
    ).toContain("https://exemplo.com/agenda");
  });
});
