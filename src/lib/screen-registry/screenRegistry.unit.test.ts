import { describe, expect, it } from "vitest";
import {
  SCREEN_REGISTRY,
  divergentScreens,
  findScreenByPath,
  getScreen,
  pendingDecisions,
  searchScreens,
  validateRegistry,
} from "./screenRegistry";

describe("screenRegistry (glossário único de telas)", () => {
  it("registro é válido: sem id/label duplicado nem alias colidindo", () => {
    expect(validateRegistry()).toEqual([]);
  });

  it("um tab pode ter vários destinos com nome próprio (dashboard)", () => {
    expect(findScreenByPath("/app/home")?.label).toBe("Portal dos 11 Módulos");
    expect(findScreenByPath("/app/dashboard")?.label).toBe("Cockpit Operacional");
  });

  it("destino por rota+query resolve a view de decisores", () => {
    expect(getScreen("contacts-decisores")?.query).toBe("?view=decisores");
    expect(getScreen("contacts")?.label).toBe("Contatos & Decisores");
  });

  it("alias antigo acha a tela na busca, exibição segue canônica", () => {
    const found = searchScreens("command center");
    expect(found.map((entry) => entry.id)).toContain("dashboard-cockpit");
    expect(found.every((entry) => entry.label !== "Command Center")).toBe(true);
    expect(searchScreens("funil").map((entry) => entry.id)).toContain("crm");
    expect(searchScreens("pesquisa de mercado").map((entry) => entry.id)).toContain(
      "market-intelligence",
    );
  });

  it("busca ignora acento e caixa, e não expõe tela oculta", () => {
    expect(searchScreens("PROSPECCAO").length).toBeGreaterThan(0);
    expect(searchScreens("voice hub")).toEqual([]);
  });

  it("divergências sidebar × tabMeta ficam registradas, não escondidas", () => {
    const ids = divergentScreens().map((entry) => entry.id);
    expect(ids).toContain("crm"); // Pipeline × Pipeline CRM
    expect(ids).toContain("market-intelligence"); // Pesquisa LDR × Pesquisa de Mercado
    expect(ids).toContain("dashboard-cockpit"); // Cockpit × Command Center
    expect(ids).toContain("dialer"); // colisão Cadências registrada
  });

  it("decisões do Marks pendentes, nenhuma tela renomeada por conta própria", () => {
    const pending = pendingDecisions().map((entry) => entry.id);
    expect(pending).toContain("crm"); // Pipeline × Funil
    expect(pending).toContain("dashboard-cockpit"); // Command Center
    expect(pending).toContain("market-intelligence"); // LDR × Pesquisa de Mercado
    expect(getScreen("crm")?.label).toBe("Pipeline");
    expect(getScreen("market-intelligence")?.label).toBe("Pesquisa LDR");
    for (const entry of pendingDecisions()) {
      expect(entry.decision?.options.length).toBeGreaterThan(0);
    }
  });

  it("discador não se chama Cadências no registro (colisão corrigida)", () => {
    expect(getScreen("dialer")?.label).toBe("Discador");
    expect(
      SCREEN_REGISTRY.filter(
        (entry) => entry.status === "ativo" && entry.label === "Cadências",
      ),
    ).toHaveLength(1);
  });

  it("validateRegistry pega duplicidade e colisão de alias", () => {
    const broken = [
      ...SCREEN_REGISTRY,
      { ...SCREEN_REGISTRY[0] },
      {
        id: "x", tab: "x", label: "Pipeline", aliases: ["Cadências"],
        status: "ativo" as const,
      },
    ];
    const problems = validateRegistry(broken).map((issue) => issue.problem);
    expect(problems.some((p) => p.includes("id duplicado"))).toBe(true);
    expect(problems.some((p) => p.includes("repetido"))).toBe(true);
    expect(problems.some((p) => p.includes("colide"))).toBe(true);
  });
});
