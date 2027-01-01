import { describe, it, expect, vi, beforeEach } from 'vitest';
import client from 'prom-client';

/**
 * Auditoria de tenancy (Onda 2, Agente 04): antes desta correção, o job semanal de vendas
 * (`weeklyPdfReport.worker.ts`) processava só a PRIMEIRA organização encontrada por
 * `prisma.lead.findFirst` (sem nenhum `requestContext.run`, então na prática nem essa era
 * encontrada de verdade sob RLS real — ver o comentário completo no arquivo fonte) e devolvia
 * `status: 'success'` mesmo sem enviar nada a ninguém (PDF "stub" nunca implementado). Este teste
 * prova, com Prisma/mailer mockados (sem depender de Postgres real), que a versão corrigida:
 * (1) descobre TODA organização com lead, não só a primeira;
 * (2) roda o trabalho de cada organização dentro do tenant correto (`requestContext`);
 * (3) só reporta "sent" quando um e-mail real foi de fato enviado a um destinatário real.
 */

vi.mock('../../../../src/lib/queue/redis.js', () => ({ connection: {} }));

const organizationFindMany = vi.fn();
const leadFindFirst = vi.fn();
const userFindMany = vi.fn();
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: {
    organization: { findMany: (...args: unknown[]) => organizationFindMany(...args) },
    lead: { findFirst: (...args: unknown[]) => leadFindFirst(...args) },
    user: { findMany: (...args: unknown[]) => userFindMany(...args) },
  },
}));

const dashboardMock = vi.fn();
vi.mock('../../../../src/features/analytics/analytics.service.js', () => ({
  analyticsService: { dashboard: (...args: unknown[]) => dashboardMock(...args) },
}));

const sendEmailMock = vi.fn();
vi.mock('../../../../src/lib/email/mailer.js', () => ({
  sendEmail: (...args: unknown[]) => sendEmailMock(...args),
}));

vi.mock('../../../../src/config/env.js', () => ({
  env: { SMTP_HOST: 'smtp.test.local' },
}));

import { requestContext } from '../../../../src/lib/async-context';
import { runWeeklySalesReportJob } from '../../../../src/features/crm/jobs/weeklyPdfReport.worker';

const FAKE_DASHBOARD = {
  overview: { totalLeads: 3, closedThisMonth: 1, lostThisMonth: 0, conversionRate: 33.3 },
  tmqMetric: null,
  performanceReport: [
    { agent: 'user-1', isAi: false, leadsAssigned: 3, leadsQualified: 2, conversionRate: 66.6 },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  dashboardMock.mockResolvedValue(FAKE_DASHBOARD);
  sendEmailMock.mockResolvedValue({ messageId: 'msg-1' });
  leadFindFirst.mockResolvedValue({ id: 'lead-1' });
});

describe('runWeeklySalesReportJob — sem SMTP configurado', () => {
  it('não tenta descobrir organizações nem enviar nada; reporta o motivo explicitamente', async () => {
    // WORKFLOW-004 (Onda 2): weeklyPdfReport.worker.ts agora chama registerQueueForMetrics, que
    // registra gauges Prometheus no registry global (client.register) no topo do módulo. Sem
    // limpar o registry antes do vi.resetModules()+re-import abaixo, o segundo import re-executa
    // esse topo de módulo e tenta registrar o mesmo nome de gauge duas vezes, o que o prom-client
    // rejeita — mesmo padrão já usado em tests/unit/lib/ai/metrics.test.ts.
    client.register.clear();
    vi.resetModules();
    vi.doMock('../../../../src/config/env.js', () => ({ env: { SMTP_HOST: undefined } }));
    const { runWeeklySalesReportJob: run } =
      await import('../../../../src/features/crm/jobs/weeklyPdfReport.worker');

    const result = await run();

    expect(result).toEqual({ status: 'skipped_mailer_not_configured' });
    expect(organizationFindMany).not.toHaveBeenCalled();
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
});

describe('runWeeklySalesReportJob — descoberta cross-tenant', () => {
  it('processa TODA organização com lead, não só a primeira (bug corrigido)', async () => {
    organizationFindMany.mockResolvedValue([{ id: 'org-b' }, { id: 'org-a' }]);
    userFindMany.mockResolvedValue([{ email: 'gestor@org.com' }]);

    const result = await runWeeklySalesReportJob();

    expect(result.status).toBe('completed');
    if (result.status !== 'completed') throw new Error('unreachable');
    const orgIds = result.results.map((r) => r.organizationId).sort();
    expect(orgIds).toEqual(['org-a', 'org-b']);
    expect(sendEmailMock).toHaveBeenCalledTimes(2);
  });

  it('a descoberta cross-tenant roda com bypass, e o trabalho por organização roda com o tenant real (nunca bypass)', async () => {
    organizationFindMany.mockImplementation(async () => {
      expect(requestContext.getStore()?.bypassRls).toBe(true);
      return [{ id: 'org-a' }];
    });
    leadFindFirst.mockImplementation(async () => {
      expect(requestContext.getStore()?.tenantId).toBe('org-a');
      expect(requestContext.getStore()?.bypassRls).toBeUndefined();
      return { id: 'lead-1' };
    });
    userFindMany.mockImplementation(async () => {
      expect(requestContext.getStore()?.tenantId).toBe('org-a');
      expect(requestContext.getStore()?.bypassRls).toBeUndefined();
      return [{ email: 'gestor@org-a.com' }];
    });
    dashboardMock.mockImplementation(async (organizationId: string) => {
      expect(requestContext.getStore()?.tenantId).toBe(organizationId);
      return FAKE_DASHBOARD;
    });

    const result = await runWeeklySalesReportJob();

    expect(result.status).toBe('completed');
    expect(sendEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'gestor@org-a.com', subject: 'Relatório Semanal de Vendas' }),
    );
  });

  it('organização sem nenhum ADMIN/GESTOR real não recebe e-mail nenhum (nunca um destinatário inventado)', async () => {
    organizationFindMany.mockResolvedValue([{ id: 'org-sem-gestor' }]);
    userFindMany.mockResolvedValue([]);

    const result = await runWeeklySalesReportJob();

    expect(result.status).toBe('completed');
    if (result.status !== 'completed') throw new Error('unreachable');
    expect(result.results).toEqual([
      { organizationId: 'org-sem-gestor', status: 'skipped_no_recipients' },
    ]);
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(dashboardMock).not.toHaveBeenCalled();
  });

  it('nenhuma organização com lead: reporta o estado real, não um "success" vazio', async () => {
    organizationFindMany.mockResolvedValue([{ id: 'org-a' }]);
    leadFindFirst.mockResolvedValue(null);

    const result = await runWeeklySalesReportJob();

    expect(result).toEqual({ status: 'no_organizations_with_leads' });
  });

  it('falha em tudo é falha do job (retry/DLQ), nunca "completed" com zero envios', async () => {
    organizationFindMany.mockResolvedValue([{ id: 'org-a' }]);
    userFindMany.mockResolvedValue([{ email: 'gestor@org-a.com' }]);
    sendEmailMock.mockRejectedValue(new Error('SMTP fora do ar'));

    await expect(runWeeklySalesReportJob()).rejects.toThrow('SMTP fora do ar');
  });

  it('destinatários duplicados (caixa/espaço) recebem um único e-mail; existência sob tenant exclui soft-deletados', async () => {
    organizationFindMany.mockResolvedValue([{ id: 'org-a' }]);
    userFindMany.mockResolvedValue([
      { email: 'gestor@org-a.com' },
      { email: ' GESTOR@org-a.com ' },
      { email: 'outro@org-a.com' },
    ]);
    sendEmailMock.mockResolvedValue(undefined);

    const result = await runWeeklySalesReportJob();

    expect(sendEmailMock).toHaveBeenCalledTimes(2);
    expect(leadFindFirst.mock.calls[0][0].where).toEqual({
      organizationId: 'org-a',
      deletedAt: null,
    });
    if (result.status !== 'completed') throw new Error('unreachable');
    expect(result.results).toEqual([{ organizationId: 'org-a', status: 'sent', recipients: 2 }]);
  });
});
