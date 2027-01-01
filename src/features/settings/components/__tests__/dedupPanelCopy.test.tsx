// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../../../lib/api.js', () => ({ api: apiMock }));
vi.mock('../../../../lib/clientLogger.js', () => ({
  clientLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock('../../../../lib/toast.js', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { CompanyDedupPanel } from '../CompanyDedupPanel.js';
import {
  formatDedupAmount,
  normalizeCompanyDedupGroups,
  normalizeLeadDedupGroups,
} from '../dedupPanelCopy.js';
import { LeadDedupPanel } from '../LeadDedupPanel.js';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('FIX-DEDUP-44 painéis de deduplicação com artefato de cópia', () => {
  it('lead: sobrevivente variante casa id limpo, título só-invisível vira fallback, moeda limpa', () => {
    const [group] = normalizeLeadDedupGroups([
      {
        contactId: 'ｃｏｎｔａｃｔ-１\u200b',
        survivorId: 'ｌｅａｄ-１\ufeff',
        duplicateIds: ['lead-2', 'ｌｅａｄ-２', 'lead-1'],
        leads: [
          {
            id: 'lead-1',
            title: '\u200b\ufeff',
            amount: 100,
            currency: 'ｂｒｌ',
            status: 'Ｎｏｖｏ\u200b',
            createdAt: '2026-12-20T00:00:00.000Z',
          },
          {
            id: 'ｌｅａｄ-１',
            title: 'Duplicado de grafia',
            amount: 100,
            currency: 'BRL',
            status: 'Novo',
            createdAt: '2026-12-20T00:00:00.000Z',
          },
          {
            id: 'lead-2',
            title: 'Proposta',
            amount: null,
            currency: '\u200b',
            status: '\u200b',
            createdAt: '2026-12-20T00:00:00.000Z',
          },
        ],
      },
    ]);
    expect(group.contactId).toBe('contact-1');
    expect(group.survivorId).toBe('lead-1');
    expect(group.duplicateIds).toEqual(['lead-2']);
    expect(group.leads).toHaveLength(2);
    expect(group.leads[0]).toMatchObject({ title: null, currency: 'BRL', status: 'Novo' });
    expect(group.leads[1].status).toBe('Sem status');
    expect(formatDedupAmount(100, 'ｂｒｌ')).toContain('100');
    expect(formatDedupAmount(100, '\u200b')).toBe('100,00');
    expect(formatDedupAmount(null, 'BRL')).toBe('—');
  });

  it('empresa: matchedBy/status variante casam domínio, nome só-invisível não vence razão social', () => {
    const [group] = normalizeCompanyDedupGroups([
      {
        key: '１１２２２３３３０００１８１\u200b',
        matchedBy: 'ｃｎｐｊ' as never,
        survivorId: 'ｃｏｍｐａｎｙ-１',
        duplicateIds: ['company-2'],
        companies: [
          {
            id: 'company-1',
            legalName: 'Empresa Real LTDA',
            tradeName: '\u200b\ufeff',
            cnpj: '\u200b',
            enrichmentStatus: 'Ｅｎｒｉｑｕｅｃｉｄｏ\u200b',
            createdAt: '2026-12-20T00:00:00.000Z',
          },
          {
            id: 'company-2',
            legalName: 'Outra LTDA',
            tradeName: 'Outra',
            cnpj: null,
            enrichmentStatus: '\u200b',
            createdAt: '2026-12-20T00:00:00.000Z',
          },
        ],
      },
    ]);
    expect(group.matchedBy).toBe('cnpj');
    expect(group.survivorId).toBe('company-1');
    expect(group.companies[0]).toMatchObject({
      tradeName: '',
      cnpj: null,
      enrichmentStatus: 'Enriquecido',
    });
    expect(group.companies[1].enrichmentStatus).toBe('Sem status');
  });

  it('render lead: sobrevivente destacado e título fallback, sem quebrar na moeda variante', async () => {
    apiMock.get.mockResolvedValue({
      groups: [
        {
          contactId: 'contact-1',
          survivorId: 'ｌｅａｄ-１\u200b',
          duplicateIds: ['lead-2'],
          leads: [
            {
              id: 'lead-1',
              title: '\u200b',
              amount: 100,
              currency: 'ｂｒｌ',
              status: 'Novo',
              createdAt: '2026-12-20T00:00:00.000Z',
            },
            {
              id: 'lead-2',
              title: 'Proposta',
              amount: 50,
              currency: 'BRL',
              status: 'Novo',
              createdAt: '2026-12-20T00:00:00.000Z',
            },
          ],
        },
      ],
    });
    render(<LeadDedupPanel />);
    expect(await screen.findByText('Sobrevivente')).toBeInTheDocument();
    expect(screen.getByText(/Negócio sem título/)).toBeInTheDocument();
  });

  it('render empresa: casado por CNPJ e razão social quando fantasia só-invisível', async () => {
    apiMock.get.mockResolvedValue({
      groups: [
        {
          key: '11222333000181',
          matchedBy: 'ｃｎｐｊ',
          survivorId: 'ｃｏｍｐａｎｙ-１',
          duplicateIds: ['company-2'],
          companies: [
            {
              id: 'company-1',
              legalName: 'Empresa Real LTDA',
              tradeName: '\u200b',
              cnpj: '\u200b',
              enrichmentStatus: 'Ｅｎｒｉｑｕｅｃｉｄｏ',
              createdAt: '2026-12-20T00:00:00.000Z',
            },
            {
              id: 'company-2',
              legalName: 'Outra LTDA',
              tradeName: 'Outra',
              cnpj: null,
              enrichmentStatus: 'Pendente',
              createdAt: '2026-12-20T00:00:00.000Z',
            },
          ],
        },
      ],
    });
    render(<CompanyDedupPanel />);
    expect(await screen.findByText('Sobrevivente')).toBeInTheDocument();
    expect(screen.getByText(/Casado por CNPJ/)).toBeInTheDocument();
    expect(screen.getByText(/Empresa Real LTDA/)).toBeInTheDocument();
    expect(screen.getAllByText(/^sem CNPJ ·/)).toHaveLength(2);
  });
});
