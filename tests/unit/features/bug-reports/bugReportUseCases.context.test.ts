import { describe, expect, it, vi } from 'vitest';
import { BugReportUseCases } from '../../../../src/features/bug-reports/application/BugReportUseCases.js';
import type { BugReportRepository } from '../../../../src/features/bug-reports/domain/BugReport.js';

/**
 * PEND-186 (Agente 88): o contexto do bug report é "estrutura livre vinda do frontend" —
 * o servidor NÃO pode confiar na sanitização do cliente (bugReport.api.ts). url/route/
 * userAgent passam por redactText antes de persistir, cobrindo clientes antigos, chamadas
 * diretas à API e params sensíveis fora da blocklist do cliente.
 */
function makeRepo() {
  const create = vi.fn(async (data: Record<string, unknown>) => ({
    id: 'report-1',
    ...data,
  }));
  const repo: BugReportRepository = {
    create: create as unknown as BugReportRepository['create'],
    findManyForOrganization: vi.fn(),
    updateStatus: vi.fn(),
  };
  return { repo, create };
}

const baseInput = {
  organizationId: 'org-1',
  userId: 'user-1',
  title: 'Erro ao salvar lead',
  description: 'Botão não responde',
  severity: 'HIGH',
};

describe('BugReportUseCases — sanitização server-side do contexto (PEND-186)', () => {
  it('redige ?token= e valores sensíveis na URL persistida, mesmo sem sanitização do cliente', async () => {
    const { repo, create } = makeRepo();
    const useCases = new BugReportUseCases(repo);

    await useCases.createBugReport({
      ...baseInput,
      context: {
        url: 'https://app.birthhub360.com.br/crm?tab=leads&token=supersecret123&view=kanban',
        route: '/crm',
        userAgent: 'Mozilla/5.0',
      },
    });

    const persisted = create.mock.calls[0][0] as { context: { url: string } };
    expect(persisted.context.url).not.toContain('supersecret123');
    expect(persisted.context.url).not.toContain('token=supersecret');
    // Parâmetros não sensíveis e a origem/caminho continuam úteis para diagnóstico.
    expect(persisted.context.url).toContain('app.birthhub360.com.br');
    expect(persisted.context.url).toContain('/crm');
  });

  it('redige JWT e Bearer embutidos em qualquer campo string do contexto', async () => {
    const { repo, create } = makeRepo();
    const useCases = new BugReportUseCases(repo);
    // JWT sintético montado em runtime (mesmo motivo do bugReport.sanitize.test.ts:
    // literal "eyJ....eyJ...." dispara falso-positivo do gitleaks).
    const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'sig123'].join('.');

    await useCases.createBugReport({
      ...baseInput,
      context: {
        url: `https://app.birthhub360.com.br/auth?next=${jwt}`,
        route: '/auth',
        userAgent: 'TestAgent Bearer abc.def.ghi token=raw-secret',
      },
    });

    const persisted = create.mock.calls[0][0] as {
      context: { url: string; userAgent: string };
    };
    expect(persisted.context.url).not.toContain(jwt);
    expect(persisted.context.url).not.toContain('eyJzdWIi');
    expect(persisted.context.userAgent).not.toContain('abc.def.ghi');
    expect(persisted.context.userAgent).not.toContain('raw-secret');
  });

  it('preserva URL de contexto sem dados sensíveis', async () => {
    const { repo, create } = makeRepo();
    const useCases = new BugReportUseCases(repo);

    await useCases.createBugReport({
      ...baseInput,
      context: {
        url: 'https://app.birthhub360.com.br/crm?tab=leads&view=kanban',
        route: '/crm',
        userAgent: 'Mozilla/5.0 (Windows NT 10.0)',
      },
    });

    const persisted = create.mock.calls[0][0] as {
      context: { url: string; userAgent: string };
    };
    expect(persisted.context.url).toBe(
      'https://app.birthhub360.com.br/crm?tab=leads&view=kanban',
    );
    expect(persisted.context.userAgent).toBe('Mozilla/5.0 (Windows NT 10.0)');
  });
});
