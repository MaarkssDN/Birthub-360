// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { resolveDealPipelineColumns } from '../../../../components/CrmBoard.js';
import type { Lead, LeadStatus } from '../../../../types/index.js';
import type { CrmPipeline } from '../../../crm360/crm360.types.js';
import {
  boardPipelineMetrics,
  canonicalBoardStatus,
  filterBoardLeads,
  groupLeadsByBoardStatus,
} from '../crmBoardCopy.js';

function makeLead(overrides: Partial<Lead> = {}): Lead {
  return {
    id: 'lead-1',
    status: 'Lead Recebido',
    currency: 'BRL',
    tags: [],
    companyId: null,
    contactId: null,
    title: 'Lead de teste',
    amount: 10000,
    probability: 50,
    score: null,
    createdAt: '2026-08-01T12:00:00.000Z',
    updatedAt: '2026-08-01T12:00:00.000Z',
    ...overrides,
  } as Lead;
}

const COLUMNS: LeadStatus[] = ['Lead Recebido', 'Qualificação (SDR)', 'Convertido em Oportunidade'];

describe('FIX-PIPELINES-51 — agrupamento/filtros do CrmBoard na variante de cópia', () => {
  it('lead com status variante cai na coluna limpa, sem sumir nem duplicar coluna', () => {
    const variant = makeLead({ status: 'Ｌｅａｄ Ｒｅｃｅｂｉｄｏ​' as Lead['status'] });
    const grouped = groupLeadsByBoardStatus([variant, makeLead({ id: 'lead-2' })], COLUMNS);
    expect(grouped['Lead Recebido']).toHaveLength(2);
    expect(canonicalBoardStatus('Ｑｕａｌｉｆｉｃａçãｏ （ＳＤＲ）', COLUMNS)).toBe(
      'Qualificação (SDR)',
    );
    expect(canonicalBoardStatus('​', COLUMNS)).toBeNull();
    // Status desconhecido segue fora das colunas conhecidas (comportamento atual).
    expect(
      groupLeadsByBoardStatus([makeLead({ status: 'Outro' as Lead['status'] })], COLUMNS)[
        'Lead Recebido'
      ],
    ).toHaveLength(0);
  });

  it('colunas do funil de negócios casam entidade/estágio/lead em variante', () => {
    const pipeline = {
      id: 'pipe-1',
      name: 'Negócios',
      entity: 'Ｎｅｇｏｃｉｏ',
      active: 'ｔｒｕｅ',
      stages: [
        {
          id: 'stage-2',
          name: 'Ｐｒｏｐｏｓｔａ Ｅｎｖｉａｄａ',
          sortOrder: '２',
          leadStatus: 'Ｐｒｏｐｏｓｔａ_Ｅｎｖｉａｄａ',
        },
        {
          id: 'stage-1',
          name: '​',
          sortOrder: '１',
          leadStatus: 'Ｎｏｖａ_Ｏｐｏｒｔｕｎｉｄａｄｅ',
        },
      ],
    } as unknown as CrmPipeline;
    const { columns, stageLabelsByStatus } = resolveDealPipelineColumns(
      [pipeline],
      [
        makeLead({ status: 'Ｐｒｏｐｏｓｔａ Ｅｎｖｉａｄａ' as Lead['status'] }),
        makeLead({ id: 'lead-2', status: 'Ｅｔａｐａ Ｃｕｓｔｏｍ' as Lead['status'] }),
        makeLead({ id: 'lead-3', status: '​' as Lead['status'] }),
      ],
    );
    expect(columns).toEqual(['Nova Oportunidade', 'Proposta Enviada', 'Etapa Custom']);
    expect(stageLabelsByStatus['Nova Oportunidade']).toBe('Nova Oportunidade');
    expect(stageLabelsByStatus['Proposta Enviada']).toBe('Proposta Enviada');
  });

  it('filtros de dono/enriquecimento/temperatura/busca casam qualquer grafia', () => {
    const lead = makeLead({
      owner: 'ｕｓｅｒ-１',
      temperature: 'Ｑｕｅｎｔｅ' as Lead['temperature'],
      company: {
        tradeName: 'Ａｃｍｅ Ｌｔｄａ',
        legalName: '​',
        enrichmentStatus: 'Ｅｎｒｉｑｕｅｃｉｄｏ',
        technologies: [],
      } as Lead['company'],
    });
    const filters = {
      ownerFilter: 'user-1',
      enrichmentFilter: 'Ｅｎｒｉｑｕｅｃｉｄｏ',
      temperatureFilter: 'Quente',
      searchQuery: 'ａｃｍｅ',
    };
    expect(filterBoardLeads([lead], filters)).toHaveLength(1);
    expect(filterBoardLeads([lead], { ...filters, ownerFilter: '​' })).toHaveLength(1);
    expect(filterBoardLeads([lead], { ...filters, searchQuery: 'outra' })).toHaveLength(0);
    // Sem status de enriquecimento, o padrão Pendente segue valendo na variante.
    const pending = makeLead({
      id: 'lead-2',
      company: { tradeName: 'Beta', enrichmentStatus: '​', technologies: [] } as Lead['company'],
    });
    expect(
      filterBoardLeads([pending], {
        ownerFilter: '',
        enrichmentFilter: 'Ｐｅｎｄｅｎｔｅ',
        temperatureFilter: '',
        searchQuery: '',
      }),
    ).toHaveLength(1);
  });

  it('métricas contam temperatura/enriquecimento/ganho/valor em variante', () => {
    const metrics = boardPipelineMetrics([
      makeLead({
        temperature: 'Ｑｕｅｎｔｅ' as Lead['temperature'],
        status: 'Ｃｏｎｖｅｒｔｉｄｏ ｅｍ Ｏｐｏｒｔｕｎｉｄａｄｅ' as Lead['status'],
        amount: '１５００' as unknown as Lead['amount'],
        company: {
          tradeName: 'Acme',
          enrichmentStatus: 'Ｅｎｒｉｑｕｅｃｉｄｏ',
          technologies: [],
        } as Lead['company'],
      }),
      makeLead({ id: 'lead-2', amount: 500 }),
    ]);
    expect(metrics).toEqual({
      totalAmount: 2000,
      totalCount: 2,
      hotLeads: 1,
      enrichedCount: 1,
      winRate: 50,
    });
  });
});
