// @vitest-environment jsdom
/**
 * Auditoria WCAG 2.2 AA — componentes v2 (identidade unificada, ONDA-006-T07 · Ari).
 *
 * Executa axe-core 4.13 (já presente em node_modules via @axe-core/playwright)
 * diretamente no jsdom sobre os primitivos e estados migrados. jsdom não
 * computa layout/paint, então regras que dependem de geometria real
 * (ex.: color-contrast) retornam "incomplete" — reportadas mas não falham.
 * Violações reais de estrutura/ARIA (serious/critical) falham o teste.
 *
 * jsdom não computa layout/paint, então regras que dependem de geometria
 * real são desabilitadas explicitamente: "region" (landmark é
 * responsabilidade da página/layout, não do fragmento) e "color-contrast"
 * (sem canvas; contraste dos tokens já foi auditado estaticamente em T01
 * com WCAG AA — ver RELATORIO-ONDA006-T01.md).
 */
import React from "react";
import { render } from "@testing-library/react";
import axe from "axe-core";
import { describe, expect, it } from "vitest";
import { Button } from "../../../../src/components/ui/v2/Button.js";
import { Badge } from "../../../../src/components/ui/v2/Badge.js";
import { Input } from "../../../../src/components/ui/v2/Input.js";
import { Card, CardContent, CardHeader, CardTitle } from "../../../../src/components/ui/v2/Card.js";
import { KpiCardV2 } from "../../../../src/components/kpi/v2/KpiCardV2.js";
import { EmptyStateV2 } from "../../../../src/components/states/v2/EmptyStateV2.js";
import { ErrorStateV2 } from "../../../../src/components/states/v2/ErrorStateV2.js";
import { LoadingStateV2 } from "../../../../src/components/states/v2/LoadingStateV2.js";
import { StaleDataIndicatorV2 } from "../../../../src/components/states/v2/StaleDataIndicatorV2.js";
import { Reveal } from "../../../../src/components/motion/Reveal.js";

const AXE_OPTIONS: axe.RunOptions = {
  resultTypes: ["violations", "incomplete"],
  rules: {
    region: { enabled: false },
    "color-contrast": { enabled: false },
  },
};

async function expectNoViolations(container: HTMLElement) {
  const results = await axe.run(container, AXE_OPTIONS);
  // Incomplete (ex.: color-contrast sem canvas) é registrado para o relatório,
  // mas só violações bloqueiam — jsdom não reproduz contraste real.
  const summary = results.violations.map(
    (v) => `${v.id} [${v.impact}] ${v.nodes.length} node(s)`
  );
  expect(summary, `axe violations:\n${summary.join("\n")}`).toEqual([]);
  return results;
}

describe("[34 · Ari] axe-core WCAG 2.2 AA — componentes v2 (jsdom)", () => {
  it("Button (variantes) não gera violações axe", async () => {
    const { container } = render(
      <div>
        <Button>Primário</Button>
        <Button variant="outline">Secundário</Button>
        <Button variant="ghost">Ghost</Button>
        <Button disabled>Desabilitado</Button>
      </div>
    );
    await expectNoViolations(container);
  });

  it("Badge (variantes de status) não gera violações axe", async () => {
    const { container } = render(
      <div>
        <Badge variant="success">Ativo</Badge>
        <Badge variant="warning">Pendente</Badge>
        <Badge variant="error">Falhou</Badge>
        <Badge variant="info">Novo</Badge>
        <Badge variant="neutral">Rascunho</Badge>
      </div>
    );
    await expectNoViolations(container);
  });

  it("Input rotulado (default, error, success) não gera violações axe", async () => {
    const { container } = render(
      <form>
        <label htmlFor="nome">Nome</label>
        <Input id="nome" />
        <label htmlFor="email">E-mail</label>
        <Input id="email" variant="error" />
        <label htmlFor="fone">Telefone</label>
        <Input id="fone" variant="success" />
      </form>
    );
    const results = await expectNoViolations(container);
    expect(
      results.incomplete.map((i) => i.id)
    ).not.toContain("label");
  });

  it("Card + CardHeader/Title/Content não gera violações axe", async () => {
    const { container } = render(
      <Card>
        <CardHeader>
          <CardTitle>Resumo do funil</CardTitle>
        </CardHeader>
        <CardContent>
          <p>12 oportunidades em negociação.</p>
        </CardContent>
      </Card>
    );
    await expectNoViolations(container);
  });

  it("KpiCardV2 com delta não gera violações axe", async () => {
    const { container } = render(
      <KpiCardV2
        label="Receita do mês"
        value="R$ 48.210"
        delta={12.4}
        deltaLabel="vs. mês anterior"
      />
    );
    await expectNoViolations(container);
  });

  it("KpiCardV2 isEmpty (dado ausente) não gera violações axe", async () => {
    const { container } = render(
      <KpiCardV2 label="Conversão" value="" isEmpty />
    );
    await expectNoViolations(container);
  });

  it("EmptyStateV2 com ação não gera violações axe", async () => {
    const { container } = render(
      <EmptyStateV2
        title="Nenhum lead encontrado"
        description="Ajuste os filtros ou importe uma planilha."
        actionLabel="Importar CSV"
        onAction={() => {}}
      />
    );
    await expectNoViolations(container);
  });

  it("ErrorStateV2 (panel e compact) não gera violações axe", async () => {
    const { container } = render(
      <div>
        <ErrorStateV2
          title="Falha ao carregar métricas"
          message="Tente novamente em instantes."
          onRetry={() => {}}
        />
        <ErrorStateV2
          variant="compact"
          title="Sincronização parcial"
          message="Alguns dados podem estar desatualizados."
        />
      </div>
    );
    await expectNoViolations(container);
  });

  it("LoadingStateV2 (spinner e skeleton) não gera violações axe", async () => {
    const { container } = render(
      <div>
        <LoadingStateV2 label="Carregando dashboard" />
        <LoadingStateV2 variant="skeleton" />
      </div>
    );
    await expectNoViolations(container);
  });

  it("StaleDataIndicatorV2 com refresh não gera violações axe", async () => {
    const { container } = render(
      <StaleDataIndicatorV2
        lastUpdated={new Date("2026-11-30T10:00:00")}
        onRefresh={() => {}}
      />
    );
    await expectNoViolations(container);
  });

  it("Reveal (motion wrapper) não gera violações axe", async () => {
    const { container } = render(
      <Reveal>
        <h2>Seção de conteúdo</h2>
        <p>Texto visível mesmo sem animação.</p>
      </Reveal>
    );
    await expectNoViolations(container);
  });
});
