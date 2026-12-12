import { describe, expect, it, vi } from 'vitest';
import type { NormalizedCsvImportRow } from '../csvImport.contract.js';
import {
  type CsvImportPort,
  canImportCsv,
  canViewCsvImportReports,
  effectiveDuplicatePolicy,
  importCsvBatch,
  revertCsvImportBatch,
} from '../csvImport.service.js';

function makePort(overrides: Partial<CsvImportPort> = {}): CsvImportPort {
  let contactSeq = 0;
  let leadSeq = 0;
  return {
    findContactDuplicate: vi.fn(async () => null),
    findOrCreateCompany: vi.fn(async () => ({ id: 'company-1', created: true })),
    createContact: vi.fn(async () => ({ id: `contact-${++contactSeq}` })),
    updateContact: vi.fn(async () => undefined),
    findLeadByContact: vi.fn(async () => null),
    createLead: vi.fn(async () => ({ id: `lead-${++leadSeq}` })),
    recordBatchAudit: vi.fn(async () => undefined),
    findBatchAudit: vi.fn(async () => null),
    listBatchAudits: vi.fn(async () => []),
    softDeleteCreated: vi.fn(async () => ({ contacts: 1, leads: 1, companies: 1 })),
    recordRevertAudit: vi.fn(async () => undefined),
    ...overrides,
  };
}

const admin = { id: 'user-admin', role: 'ADMIN', organizationId: 'org-1' };
const sdr = { id: 'user-sdr', role: 'SDR', organizationId: 'org-1' };
const rows = [
  { name: 'Ana', companyName: 'Sul', email: 'ana@exemplo.com' },
  { name: 'Ana clone', companyName: 'Sul', email: 'ana@exemplo.com' },
  { name: '', companyName: 'Sul', email: 'sem-nome@exemplo.com' },
];

describe('[28 · Milo] CSV nativo etapa 1 — serviço', () => {
  it('cria contato+lead, ignora duplicado do lote e relata erro de validação', async () => {
    const port = makePort();
    const result = await importCsvBatch(port, admin, {
      batchId: 'batch-1',
      target: 'lead',
      duplicatePolicy: 'ignore',
      rows,
    });
    expect(result.created).toBe(1);
    expect(result.ignoredDuplicates).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(port.createLead).toHaveBeenCalledWith(
      'org-1',
      'company-1',
      'contact-1',
      'user-admin',
      expect.objectContaining({ email: 'ana@exemplo.com' }) as NormalizedCsvImportRow,
    );
    expect(port.recordBatchAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        batchId: 'batch-1',
        createdContactIds: ['contact-1'],
        createdLeadIds: ['lead-1'],
      }),
    );
  });

  it('duplicado existente: ignore não grava, manual_review não grava, update atualiza (ADMIN)', async () => {
    const existing = { id: 'contact-old', companyId: 'company-old' };
    for (const [policy, status] of [
      ['ignore', 'ignored_duplicate'],
      ['manual_review', 'manual_review'],
      ['update', 'updated'],
    ] as const) {
      const port = makePort({ findContactDuplicate: vi.fn(async () => existing) });
      const result = await importCsvBatch(port, admin, {
        batchId: 'batch-2',
        target: 'contact',
        duplicatePolicy: policy,
        rows: [rows[0]],
      });
      expect(result.results[0].status).toBe(status);
      expect(port.createContact).not.toHaveBeenCalled();
      if (policy === 'update') expect(port.updateContact).toHaveBeenCalledOnce();
      else expect(port.updateContact).not.toHaveBeenCalled();
    }
  });

  it('SDR é create-only: update é rebaixado para ignore e dono do lead é ele mesmo', async () => {
    expect(effectiveDuplicatePolicy('SDR', 'update')).toBe('ignore');
    expect(effectiveDuplicatePolicy('CLOSER', 'update')).toBe('ignore');
    expect(effectiveDuplicatePolicy('GESTOR', 'update')).toBe('update');

    const port = makePort({
      findContactDuplicate: vi.fn(async () => ({ id: 'c-old', companyId: 'co-old' })),
    });
    const result = await importCsvBatch(port, sdr, {
      batchId: 'batch-3',
      target: 'lead',
      duplicatePolicy: 'update',
      rows: [rows[0]],
    });
    expect(result.duplicatePolicy).toBe('ignore');
    expect(port.updateContact).not.toHaveBeenCalled();
  });

  it('permissões: VISUALIZADOR não importa, mas vê relatórios', () => {
    expect(canImportCsv('VISUALIZADOR')).toBe(false);
    expect(canImportCsv('CLOSER')).toBe(true);
    expect(canViewCsvImportReports('VISUALIZADOR')).toBe(true);
    expect(canViewCsvImportReports('UNVERIFIED')).toBe(false);
  });

  it('reversão: dono ou gestão revertem; terceiro limitado e lote repetido são barrados', async () => {
    const batch = {
      actorId: 'user-sdr',
      createdContactIds: ['contact-1'],
      createdLeadIds: ['lead-1'],
      createdCompanyIds: ['company-1'],
      reverted: false,
    };
    const port = makePort({ findBatchAudit: vi.fn(async () => batch) });
    await expect(revertCsvImportBatch(port, sdr, 'batch-1')).resolves.toMatchObject({ ok: true });
    await expect(
      revertCsvImportBatch(port, { ...sdr, id: 'outro-sdr' }, 'batch-1'),
    ).resolves.toEqual({ ok: false, reason: 'forbidden' });
    await expect(revertCsvImportBatch(port, admin, 'batch-1')).resolves.toMatchObject({
      ok: true,
    });

    const revertedPort = makePort({
      findBatchAudit: vi.fn(async () => ({ ...batch, reverted: true })),
    });
    await expect(revertCsvImportBatch(revertedPort, admin, 'batch-1')).resolves.toEqual({
      ok: false,
      reason: 'already_reverted',
    });
  });

  it('erro de gravação numa linha não derruba o lote', async () => {
    let calls = 0;
    const port = makePort({
      createContact: vi.fn(async () => {
        calls++;
        if (calls === 1) throw new Error('db down');
        return { id: 'contact-ok' };
      }),
    });
    const result = await importCsvBatch(port, admin, {
      batchId: 'batch-4',
      target: 'contact',
      duplicatePolicy: 'ignore',
      rows: [
        { name: 'Ana', companyName: 'Sul', email: 'ana@exemplo.com' },
        { name: 'Beto', companyName: 'Norte', email: 'beto@exemplo.com' },
      ],
    });
    expect(result.results.map((r) => r.status)).toEqual(['error', 'created']);
    expect(result.created).toBe(1);
  });
});
