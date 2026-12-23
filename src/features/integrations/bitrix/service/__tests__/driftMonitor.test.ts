import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bitrixSyncDriftCurrent,
  bitrixSyncDriftDetectedTotal,
  bitrixSyncDriftRecordsChecked,
  bitrixSyncDriftScanIncomplete,
  bitrixSyncDriftScanLastSuccessTimestampSeconds,
  computeRecordChecksum,
  detectBitrixLocalDrift,
} from '../driftMonitor.js';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

describe('[59 · Ruy] Monitor de drift por checksum Bitrix vs banco local', () => {
  beforeEach(() => {
    bitrixSyncDriftDetectedTotal.reset();
    bitrixSyncDriftCurrent.reset();
    bitrixSyncDriftScanLastSuccessTimestampSeconds.reset();
    bitrixSyncDriftScanIncomplete.reset();
    bitrixSyncDriftRecordsChecked.reset();
  });

  it('gera o mesmo checksum SHA-256 independentemente da ordem das chaves em fields ou espaços laterais', () => {
    const a = computeRecordChecksum({
      bitrixRecordId: '100',
      stage: 'IN_PROCESS',
      title: ' Clínica Alfa ',
      value: 1500,
      fields: { ufCrmPhone: '11999990000', ufCrmCity: 'São Paulo' },
    });

    const b = computeRecordChecksum({
      bitrixRecordId: '100',
      stage: 'IN_PROCESS',
      title: 'Clínica Alfa',
      value: 1500.0,
      fields: { ufCrmCity: 'São Paulo', ufCrmPhone: '11999990000' },
    });

    expect(a).toBe(b);
  });

  it('detecta checksum-mismatch, missing-local e missing-remote e incrementa bitrix_sync_drift_detected_total por tenant', async () => {
    const report = detectBitrixLocalDrift({
      organizationId: 'org-1',
      entityType: 'lead',
      remoteRecords: [
        {
          bitrixRecordId: '101',
          stage: 'NEW',
          title: 'Lead Sincronizado',
          value: 500,
        },
        {
          bitrixRecordId: '102',
          stage: 'CONVERTED',
          title: 'Lead Divergente',
          value: 1200,
        },
        {
          bitrixRecordId: '103',
          stage: 'NEW',
          title: 'Só no Bitrix',
          value: 300,
        },
      ],
      localRecords: [
        {
          bitrixRecordId: '101',
          localId: 'local-101',
          stage: 'NEW',
          title: 'Lead Sincronizado',
          value: 500,
        },
        {
          bitrixRecordId: '102',
          localId: 'local-102',
          stage: 'IN_PROCESS',
          title: 'Lead Divergente',
          value: 900,
        },
        {
          bitrixRecordId: '104',
          localId: 'local-104',
          stage: 'NEW',
          title: 'Órfão Local',
          value: 100,
        },
      ],
    });

    expect(report.inSyncCount).toBe(1);
    expect(report.driftedCount).toBe(3);

    expect(report.items).toEqual([
      expect.objectContaining({
        bitrixRecordId: '102',
        localId: 'local-102',
        reason: 'checksum-mismatch',
        diffFields: ['stage', 'value'],
      }),
      expect.objectContaining({
        bitrixRecordId: '103',
        localId: null,
        reason: 'missing-local',
      }),
      expect.objectContaining({
        bitrixRecordId: '104',
        localId: 'local-104',
        reason: 'missing-remote',
      }),
    ]);

    const metric = await bitrixSyncDriftDetectedTotal.get();
    expect(metric.values).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          labels: { tenant: 'org-1', entity: 'lead', reason: 'checksum-mismatch' },
          value: 1,
        }),
        expect.objectContaining({
          labels: { tenant: 'org-1', entity: 'lead', reason: 'missing-local' },
          value: 1,
        }),
        expect.objectContaining({
          labels: { tenant: 'org-1', entity: 'lead', reason: 'missing-remote' },
          value: 1,
        }),
      ]),
    );
  });

  it('scan parcial (pagesExhausted=false) não inventa missing-remote: vira unknown-partial-scan fora do drift e do contador', async () => {
  it('scan parcial (pagesExhausted=false): local sem par vira unknown-partial-scan, fora de drift e do contador', async () => {
    const report = detectBitrixLocalDrift({
      organizationId: 'org-1',
      entityType: 'lead',
      pagesExhausted: false,
      remoteRecords: [{ bitrixRecordId: '101', stage: 'NEW', title: 'Empresa A' }],
      localRecords: [
        { bitrixRecordId: '101', localId: 'l101', stage: 'NEW', title: 'Empresa A' },
        // 108 pode existir no Bitrix além do teto de páginas: ausência de prova, não drift.
        { bitrixRecordId: '108', localId: 'l108', stage: 'NEW', title: 'Empresa H' },
      ],
    });

    expect(report.inSyncCount).toBe(1);
    expect(report.driftedCount).toBe(0);
    expect(report.unknownCount).toBe(1);
    expect(report.pagesExhausted).toBe(false);
    expect(report.items).toEqual([
      expect.objectContaining({ bitrixRecordId: '108', reason: 'unknown-partial-scan' }),
    ]);
    const counter = await bitrixSyncDriftDetectedTotal.get();
    expect(counter.values).toEqual([]);
    const incomplete = await bitrixSyncDriftScanIncomplete.get();
    expect(incomplete.values).toEqual([
      expect.objectContaining({ labels: { tenant: 'org-1', entity: 'lead' }, value: 1 }),
    ]);
  });

  it('duplicidade local do mesmo bitrixRecordId vira duplicate-id e sai do in-sync (não mascara)', () => {
    const report = detectBitrixLocalDrift({
      organizationId: 'org-1',
      entityType: 'lead',
      remoteRecords: [{ bitrixRecordId: '105', stage: 'NEW', title: 'Empresa E' }],
      localRecords: [
        { bitrixRecordId: '105', localId: 'l105a', stage: 'JUNK', title: 'Empresa E' },
        { bitrixRecordId: '105', localId: 'l105b', stage: 'NEW', title: 'Empresa E' },
      remoteRecords: [{ bitrixRecordId: '101', stage: 'NEW', title: 'Alfa', value: 500 }],
        { bitrixRecordId: '101', localId: 'local-101', stage: 'NEW', title: 'Alfa', value: 500 },
        { bitrixRecordId: '104', localId: 'local-104', stage: 'NEW', title: 'Órfão', value: 100 },
      expect.objectContaining({ bitrixRecordId: '104', reason: 'unknown-partial-scan' }),
    const metric = await bitrixSyncDriftDetectedTotal.get();
    expect(metric.values).toEqual([]);
  it('scan completo (pagesExhausted=true): local sem par segue missing-remote com contador', async () => {
      pagesExhausted: true,
      remoteRecords: [],
        { bitrixRecordId: '104', localId: 'local-104', stage: 'NEW', title: 'Órfão', value: 100 },
    expect(report.driftedCount).toBe(1);
    expect(report.unknownCount).toBe(0);
    expect(report.items[0]).toEqual(
      expect.objectContaining({ bitrixRecordId: '104', reason: 'missing-remote' }),
    );
    const metric = await bitrixSyncDriftDetectedTotal.get();
    expect(metric.values).toEqual([
      expect.objectContaining({
        labels: { tenant: 'org-1', entity: 'lead', reason: 'missing-remote' },
        value: 1,
      }),
  it('bitrixRecordId duplicado vira duplicate-id e sai da comparação/in-sync', async () => {
      remoteRecords: [{ bitrixRecordId: '101', stage: 'NEW', title: 'Alfa', value: 500 }],
        { bitrixRecordId: '101', localId: 'local-101a', stage: 'NEW', title: 'Alfa', value: 500 },
        { bitrixRecordId: '101', localId: 'local-101b', stage: 'NEW', title: 'Alfa', value: 500 },
      ],
    });

    expect(report.inSyncCount).toBe(0);
    expect(report.driftedCount).toBe(1);
    expect(report.totalLocal).toBe(2);
    expect(report.uniqueLocalCount).toBe(1);
    expect(report.items).toEqual([
      expect.objectContaining({
        bitrixRecordId: '105',
        reason: 'duplicate-id',
        duplicateLocalIds: ['l105a', 'l105b'],
      }),
    ]);
  });

  it('gauge de estado atual zera quando o drift resolve e frescor/incompletude/checados são publicados', async () => {
    const drifted = detectBitrixLocalDrift({
      organizationId: 'org-1',
      entityType: 'deal',
      remoteRecords: [{ bitrixRecordId: '201', stage: 'C1:NEW', title: null, value: 1000 }],
      localRecords: [
        { bitrixRecordId: '201', localId: 'l201', stage: 'C1:NEW', title: null, value: 900 },
      ],
    });
    expect(drifted.countsByReason['checksum-mismatch']).toBe(1);
    let current = await bitrixSyncDriftCurrent.get();
    expect(current.values).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          labels: { tenant: 'org-1', entity: 'deal', reason: 'checksum-mismatch' },
          value: 1,
        }),
      ]),
    );

    const resolved = detectBitrixLocalDrift({
      organizationId: 'org-1',
      entityType: 'deal',
      remoteRecords: [{ bitrixRecordId: '201', stage: 'C1:NEW', title: null, value: 1000 }],
      localRecords: [
        { bitrixRecordId: '201', localId: 'l201', stage: 'C1:NEW', title: null, value: 1000 },
      ],
    });
    expect(resolved.driftedCount).toBe(0);
    current = await bitrixSyncDriftCurrent.get();
    expect(current.values).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          labels: { tenant: 'org-1', entity: 'deal', reason: 'checksum-mismatch' },
          value: 0,
        }),
        expect.objectContaining({
          labels: { tenant: 'org-1', entity: 'deal', reason: 'missing-remote' },
          value: 0,
        }),
      ]),
    );

    const lastSuccess = await bitrixSyncDriftScanLastSuccessTimestampSeconds.get();
    expect(lastSuccess.values[0]?.value).toBeGreaterThan(0);
    const incomplete = await bitrixSyncDriftScanIncomplete.get();
    expect(incomplete.values).toEqual([
      expect.objectContaining({ labels: { tenant: 'org-1', entity: 'deal' }, value: 0 }),
    ]);
    const checked = await bitrixSyncDriftRecordsChecked.get();
    expect(checked.values).toEqual([
      expect.objectContaining({ labels: { tenant: 'org-1', entity: 'deal' }, value: 1 }),
    ]);
  it('totais contam registros únicos, não duplicados de páginas deslocadas', () => {
    const rec = { bitrixRecordId: '201', stage: 'NEW', title: 'Alfa', value: null };
      remoteRecords: [rec, { ...rec }],
      localRecords: [{ ...rec, localId: 'local-201' }, { ...rec, localId: 'local-201' }],
    expect(report.totalRemote).toBe(1);
    expect(report.totalLocal).toBe(1);
  });
        bitrixRecordId: '101',
        duplicateLocalIds: ['local-101a', 'local-101b'],
    const metric = await bitrixSyncDriftDetectedTotal.get();
    expect(metric.values).toEqual([
        labels: { tenant: 'org-1', entity: 'lead', reason: 'duplicate-id' },
        value: 1,
});
