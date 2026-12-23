import { describe, expect, it, vi } from 'vitest';
import {
  listDeadLetterForTenant,
  scanDeadLetterGlobal,
  type DeadLetterScanClient,
} from '../../../../../src/lib/queue/dlq/scan.js';

function clientWith(rows: Array<Record<string, unknown>>) {
  const findMany = vi.fn(async () => rows);
  return { client: { auditLog: { findMany } } as DeadLetterScanClient, findMany };
}

describe('scan da DLQ (B2-15)', () => {
  it('global devolve só agregados — sem tenant, payload, erro ou jobId', async () => {
    const { client, findMany } = clientWith([
      {
        details: JSON.stringify({
          queue: 'search',
          scope: 'tenant',
          data: { leadId: 'lead-secreto' },
          lastError: 'erro com cliente@example.com',
        }),
        timestamp: new Date(),
      },
      {
        details: JSON.stringify({ queue: 'search', scope: 'system' }),
        timestamp: new Date(),
      },
      {
        details: JSON.stringify({ queue: 'whatsapp', scope: 'tenant', data: { x: 1 } }),
        timestamp: new Date(),
      },
    ]);

    const scan = await scanDeadLetterGlobal(client, { since: new Date('2026-12-15T00:00:00Z') });

    expect(scan.total).toBe(3);
    expect(scan.truncated).toBe(false);
    expect(scan.byQueueAndScope).toContainEqual({ queue: 'search', scope: 'tenant', count: 1 });
    const serialized = JSON.stringify(scan);
    expect(serialized).not.toContain('lead-secreto');
    expect(serialized).not.toContain('cliente@example.com');
    // tenantId/entityId nem são selecionados na consulta global
    const args = findMany.mock.calls[0][0] as { select: Record<string, boolean> };
    expect(args.select).toEqual({ details: true, timestamp: true });
  });

  it('global exige janela válida', async () => {
    const { client } = clientWith([]);
    await expect(
      scanDeadLetterGlobal(client, { since: new Date('inválida') }),
    ).rejects.toThrow('since');
  });

  it('detalhe sem organizationId é fail-closed', async () => {
    const { client, findMany } = clientWith([]);
    await expect(listDeadLetterForTenant(client, { organizationId: '   ' })).rejects.toThrow(
      'organizationId',
    );
    expect(findMany).not.toHaveBeenCalled();
  });

  it('detalhe filtra por tenantId, pagina por cursor e limita a página', async () => {
    const rows = Array.from({ length: 3 }, (_, i) => ({
      id: `dlq_${i}`,
      entityId: `job-${i}`,
      details: JSON.stringify({ queue: 'search', attempts: 3, reprocessKey: `k${i}` }),
      timestamp: new Date(),
    }));
    const { client, findMany } = clientWith(rows);

    const page = await listDeadLetterForTenant(client, {
      organizationId: ' org-a ',
      limit: 2,
      cursor: 'dlq_prev',
    });

    expect(page.entries).toHaveLength(2);
    expect(page.nextCursor).toBe('dlq_1');
    const args = findMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
      take: number;
      cursor: { id: string };
    };
    expect(args.where).toEqual({ action: 'QUEUE_DEAD_LETTER', tenantId: 'org-a' });
    expect(args.take).toBe(3);
    expect(args.cursor).toEqual({ id: 'dlq_prev' });
  });

  it('details inválido conta como desconhecido sem vazar (COV-RESIL)', async () => {
    const { client } = clientWith([{ details: '{invalido', timestamp: new Date() }]);
    const scan = await scanDeadLetterGlobal(client, { since: new Date('2026-12-15T00:00:00Z') });
    expect(scan.total).toBe(1);
  });
});
