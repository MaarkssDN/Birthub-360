// @vitest-environment jsdom
import { DndContext } from '@dnd-kit/core';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Lead } from '../../../../types/index.js';
import { KanbanColumn } from '../KanbanColumn.js';
import {
  dedupeKanbanLeads,
  isKanbanLeadSelected,
  normalizeKanbanLead,
  resolveKanbanOwnerName,
} from '../kanbanLeadCopy.js';

vi.mock('../../../../lib/soundEffects.js', () => ({
  SoundFX: { play: vi.fn() },
}));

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

describe('FIX-PIPELINES-50 — Kanban de leads na variante de cópia', () => {
  it('normaliza identidade/domínio/data e deduplica as duas grafias', () => {
    const variant = makeLead({
      id: 'ｌｅａｄ-１​',
      status: 'Ｌｅａｄ Ｒｅｃｅｂｉｄｏ' as Lead['status'],
      temperature: 'Ｑｕｅｎｔｅ' as Lead['temperature'],
      owner: 'ｕｓｅｒ-１',
      lastInteraction: '２０２６-０７-０１Ｔ１２:００:００.０００Ｚ' as Lead['lastInteraction'],
      company: {
        tradeName: '​',
        legalName: 'Ａｃｍｅ Ｌｔｄａ',
        segment: '​',
        enrichmentStatus: 'Ｅｎｒｉｑｕｅｃｉｄｏ',
        enrichmentSource: 'Ａｐｏｌｌｏ',
        technologies: ['Ｒｅａｃｔ', '​'],
      } as Lead['company'],
    });
    const [lead] = dedupeKanbanLeads([variant, makeLead()]);
    expect(lead.id).toBe('lead-1');
    expect(lead.status).toBe('Lead Recebido');
    expect(lead.temperature).toBe('Quente');
    expect(lead.owner).toBe('user-1');
    expect(lead.company?.tradeName).toBe('');
    expect(lead.company?.legalName).toBe('Acme Ltda');
    expect(lead.company?.segment).toBeNull();
    expect(lead.company?.enrichmentStatus).toBe('Enriquecido');
    expect(lead.company?.technologies).toEqual(['React']);
    expect(dedupeKanbanLeads([variant, makeLead()])).toHaveLength(1);
    expect(normalizeKanbanLead(makeLead({ owner: '​' })).owner).toBeNull();
  });

  it('seleção e dono casam qualquer grafia', () => {
    expect(isKanbanLeadSelected(new Set(['ｌｅａｄ-１​']), 'lead-1')).toBe(true);
    expect(isKanbanLeadSelected(new Set(['lead-2']), 'lead-1')).toBe(false);
    expect(resolveKanbanOwnerName({ 'ｕｓｅｒ-１': 'Ｍａｒｉａ' }, 'user-1')).toBe('Maria');
    expect(resolveKanbanOwnerName({}, '​')).toBeNull();
  });

  it('coluna variante exibe status limpo, um card só, seleção, dono e estagnação', () => {
    const stale = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    const fullwidthStale = stale.replace(/[0-9]/g, (d) => String.fromCharCode(0xff10 + Number(d)));
    const lead = makeLead({
      id: 'ｌｅａｄ-１​',
      owner: 'ｕｓｅｒ-１',
      temperature: 'Ｑｕｅｎｔｅ' as Lead['temperature'],
      lastInteraction: fullwidthStale as Lead['lastInteraction'],
      company: {
        tradeName: '​',
        legalName: 'Ａｃｍｅ Ｌｔｄａ',
        enrichmentStatus: 'Ｅｎｒｉｑｕｅｃｉｄｏ',
        enrichmentSource: 'Ａｐｏｌｌｏ',
        technologies: [],
      } as Lead['company'],
    });
    render(
      <DndContext>
        <KanbanColumn
          status={'Ｌｅａｄ Ｒｅｃｅｂｉｄｏ​' as Lead['status']}
          leads={[lead, makeLead()]}
          onCardClick={vi.fn()}
          selectedLeadIds={new Set(['lead-1'])}
          selectionMode
          ownerNameById={{ 'user-1': 'Maria' }}
        />
      </DndContext>,
    );
    expect(screen.getByText('Lead Recebido')).toBeInTheDocument();
    expect(screen.getAllByText('Acme Ltda')).toHaveLength(1);
    expect(screen.getByText('Quente')).toBeInTheDocument();
    expect(screen.getByText('Apollo')).toBeInTheDocument();
    expect(screen.getByText(/Maria/)).toBeInTheDocument();
    expect(screen.getByTitle(/lead\(s\) estagnado\(s\)/)).toBeInTheDocument();
    expect(screen.getByLabelText('Desmarcar Acme Ltda')).toBeInTheDocument();
  });
});
