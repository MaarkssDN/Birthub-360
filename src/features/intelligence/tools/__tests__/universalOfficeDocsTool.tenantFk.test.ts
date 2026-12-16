import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-AUTORIZACAO-3-20261215 — `universal_office_suite` aceitava
 * `leadId`/`companyId` dos argumentos sem conferir o tenant e gravava Note
 * (FK simples) em lead/empresa de outra organização.
 */
const m = vi.hoisted(() => ({
  leadFindFirst: vi.fn(),
  companyFindFirst: vi.fn(),
  noteCreate: vi.fn(),
  ingestText: vi.fn(),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    lead: { findFirst: m.leadFindFirst },
    company: { findFirst: m.companyFindFirst },
    note: { create: m.noteCreate },
    googleWorkspaceConnection: { findFirst: vi.fn().mockResolvedValue(null) },
  },
}));

vi.mock('../../../../lib/context.js', () => ({ getTenantId: () => 'org-a' }));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../../knowledge/ingestion.service.js', () => ({
  IngestionService: class {
    ingestText = m.ingestText;
  },
}));
vi.mock('../../../../lib/integrations/integrationSettings.repository.js', () => ({
  integrationSettingsRepository: { lookup: vi.fn(), getStatus: vi.fn() },
}));

import { universalOfficeDocsTool } from '../universalOfficeDocsTool.js';

const invoke = async (input: Record<string, unknown>) =>
  JSON.parse(String(await universalOfficeDocsTool.invoke(input)));

beforeEach(() => {
  vi.clearAllMocks();
  m.noteCreate.mockResolvedValue({ id: 'note-1' });
  m.ingestText.mockResolvedValue({ id: 'doc-1' });
});

describe('universal_office_suite — guarda de FK por tenant', () => {
  it('lead de outro tenant: erro antes de ingerir/gravar Note', async () => {
    m.leadFindFirst.mockResolvedValue(null);
    const result = await invoke({
      docType: 'word_or_gdoc',
      title: 'Proposta',
      leadId: 'lead-de-outro-tenant',
    });
    expect(result.error).toMatch(/Lead vinculado não encontrado/);
    expect(m.ingestText).not.toHaveBeenCalled();
    expect(m.noteCreate).not.toHaveBeenCalled();
  });

  it('empresa de outro tenant: erro antes de ingerir/gravar Note', async () => {
    m.companyFindFirst.mockResolvedValue(null);
    const result = await invoke({
      docType: 'word_or_gdoc',
      title: 'Proposta',
      companyId: 'co-de-outro-tenant',
    });
    expect(result.error).toMatch(/Empresa vinculada não encontrada/);
    expect(m.noteCreate).not.toHaveBeenCalled();
  });

  it('lead do próprio tenant: gera e vincula a Note', async () => {
    m.leadFindFirst.mockResolvedValue({ id: 'lead-1' });
    const result = await invoke({
      docType: 'word_or_gdoc',
      title: 'Proposta',
      leadId: 'lead-1',
    });
    expect(result.success).toBe(true);
    expect(m.noteCreate).toHaveBeenCalledTimes(1);
  });
});
