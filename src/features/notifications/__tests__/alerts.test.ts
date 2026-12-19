import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Central de Notificações destino P0–P2: dedup, registro e despacho simulado. */
const registry = new Map<string, { id: string; value: any }>();
let seq = 0;

const prismaMock = {
  notification: { create: vi.fn(async () => ({ id: `n${++seq}` })) },
  notificationPreference: { findMany: vi.fn(async () => []) },
  setting: {
    findFirst: vi.fn(async (args: any) => {
      const row = registry.get(`${args.where.organizationId}:${args.where.key}`);
      return row ? { id: row.id, value: structuredClone(row.value) } : null;
    }),
    findMany: vi.fn(async (args: any) =>
      [...registry.entries()]
        .filter(([k]) => k.startsWith(`${args.where.organizationId}:`))
        .map(([, v]) => ({ value: structuredClone(v.value) })),
    ),
    create: vi.fn(async (args: any) => {
      const id = `s${++seq}`;
      registry.set(`${args.data.organizationId}:${args.data.key}`, {
        id,
        value: structuredClone(args.data.value),
      });
      return { id };
    }),
    update: vi.fn(async (args: any) => {
      for (const [k, v] of registry.entries()) {
        if (v.id === args.where.id) registry.set(k, { id: v.id, value: structuredClone(args.data.value) });
      }
      return {};
    }),
  },
};
const notifyNotification = vi.fn();

vi.mock('../../../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../../lib/logger.js', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock('../sse.service.js', () => ({ sseService: { notifyNotification } }));

const { ingestAlert, acknowledgeAlert, resolveAlert, listOccurrences, channelsForSeverity, buildWeeklyConsolidation } =
  await import('../alerts/alert.service.js');

const base = {
  organizationId: 'org1',
  alertname: 'BitrixSyncFailuresHigh',
  severity: 'P0' as const,
  entity: 'bitrix-sync',
  reason: 'falhas acima do limiar',
  responsavel: '59/53',
  count: 7,
};
const t0 = new Date('2026-12-13T03:00:00Z');

beforeEach(() => {
  registry.clear();
  vi.clearAllMocks();
  prismaMock.notification.create.mockImplementation(async () => ({ id: `n${++seq}` }));
});

describe('alertas P0–P2 na Central (simulado, sem envio real)', () => {
  it('canais por severidade conforme decisão', () => {
    expect(channelsForSeverity('P0')).toEqual(['central', 'email-simulado']);
    expect(channelsForSeverity('P1')).toEqual(['central', 'email-simulado']);
    expect(channelsForSeverity('P2')).toEqual(['central']);
    expect(channelsForSeverity('P3')).toEqual([]);
  });

  it('P0 cria ocorrência + notificação Central + e-mail apenas simulado', async () => {
    const { status, occurrence } = await ingestAlert(base, t0);
    expect(status).toBe('criada');
    expect(prismaMock.notification.create).toHaveBeenCalledTimes(1);
    const data = prismaMock.notification.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ kind: 'Erro', entity: 'alert', userId: null });
    expect(data.body).not.toContain('org1');
    expect(occurrence.simulatedDispatches).toEqual([
      { channel: 'email', destinatario: 'simulado', at: t0.toISOString(), status: 'simulado' },
    ]);
    expect(occurrence.responsavel).toBe('59/53');
  });

  it('mesmo alerta 3× na janela = 1 notificação, ocorrência com 3 repetições', async () => {
    await ingestAlert(base, t0);
    const second = await ingestAlert(base, new Date(t0.getTime() + 10 * 60_000));
    const third = await ingestAlert(base, new Date(t0.getTime() + 20 * 60_000));
    expect(second.status).toBe('duplicado');
    expect(third.status).toBe('duplicado');
    expect(third.occurrence.repetitions).toBe(3);
    expect(prismaMock.notification.create).toHaveBeenCalledTimes(1);
  });

  it('P0 aberto sem reconhecimento repete após 1h; reconhecido não repete', async () => {
    await ingestAlert(base, t0);
    const repeat = await ingestAlert(base, new Date(t0.getTime() + 61 * 60_000));
    expect(repeat.status).toBe('repetido');
    expect(prismaMock.notification.create).toHaveBeenCalledTimes(2);

    await acknowledgeAlert('org1', repeat.occurrence.dedupKey);
    const afterAck = await ingestAlert(base, new Date(t0.getTime() + 3 * 60 * 60_000));
    expect(afterAck.status).toBe('duplicado');
    expect(afterAck.occurrence.state).toBe('reconhecida');
    expect(prismaMock.notification.create).toHaveBeenCalledTimes(2);
  });

  it('P2 só Central, sem despacho simulado, e não repete', async () => {
    const p2 = { ...base, severity: 'P2' as const, alertname: 'BitrixDriftScanIncomplete' };
    const first = await ingestAlert(p2, t0);
    expect(first.occurrence.simulatedDispatches).toEqual([]);
    const again = await ingestAlert(p2, new Date(t0.getTime() + 48 * 60 * 60_000));
    expect(again.status).toBe('duplicado');
    expect(prismaMock.notification.create).toHaveBeenCalledTimes(1);
  });

  it('P3 só consolida: registro sem notificação', async () => {
    const { status, occurrence } = await ingestAlert({ ...base, severity: 'P3' }, t0);
    expect(status).toBe('consolidado');
    expect(occurrence.notificationId).toBeNull();
    expect(prismaMock.notification.create).not.toHaveBeenCalled();
    expect(await listOccurrences('org1')).toHaveLength(1);
  });

  it('resolução fecha; redisparo em 7 dias é reincidência da mesma ocorrência', async () => {
    const { occurrence } = await ingestAlert(base, t0);
    const resolved = await resolveAlert(
      'org1',
      occurrence.dedupKey,
      { by: 'u1', note: 'sync restabelecido' },
      new Date(t0.getTime() + 60 * 60_000),
    );
    expect(resolved?.state).toBe('resolvida');
    expect(resolved?.resolution?.note).toBe('sync restabelecido');

    const again = await ingestAlert(base, new Date(t0.getTime() + 3 * 24 * 60 * 60_000));
    expect(again.status).toBe('reincidencia');
    expect(again.occurrence.id).toBe(occurrence.id);
    expect(again.occurrence.recurrenceCount).toBe(1);
    expect(again.occurrence.state).toBe('aberta');
  });

  it('consolidado semanal agrega severidade/estado e ignora fora da janela', async () => {
    await ingestAlert({ ...base, alertname: 'A' }, t0);
    await ingestAlert({ ...base, alertname: 'A' }, t0);
    await ingestAlert({ ...base, alertname: 'B', severity: 'P3' }, t0);
    const occurrences = await listOccurrences('org1');
    const report = buildWeeklyConsolidation(occurrences, new Date(t0.getTime() + 24 * 60 * 60 * 1000));
    expect(report.total).toBe(2);
    expect(report.bySeverity).toMatchObject({ P0: 1, P3: 1 });
    expect(report.repetitions).toBe(3);
    expect(report.simulatedDispatches).toBe(1);
    expect(report.topAlertnames[0]).toMatchObject({ alertname: 'A', repetitions: 2 });
    const stale = buildWeeklyConsolidation(occurrences, new Date(t0.getTime() + 30 * 24 * 60 * 60 * 1000));
    expect(stale.total).toBe(0);
  });

  it('mesma chave em outra organização não deduplica (isolamento por tenant)', async () => {
    await ingestAlert(base, t0);
    const other = await ingestAlert({ ...base, organizationId: 'org2' }, t0);
    expect(other.status).toBe('criada');
    expect(prismaMock.notification.create).toHaveBeenCalledTimes(2);
    expect(await listOccurrences('org1')).toHaveLength(1);
    expect(await listOccurrences('org2')).toHaveLength(1);
  });
});
