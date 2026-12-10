// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lead, LeadQualification } from '../../../../types/index.js';
import type { LeadScoreResult } from '../../domain/leadScoreCalculator.js';
import { LeadDetailDrawerBantSection } from '../LeadDetailDrawerBantSection.js';

vi.mock('../../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

const makeScore = (over: Partial<LeadScoreResult> = {}): LeadScoreResult => ({
  score: 80,
  temperature: 'Quente',
  breakdown: { budgetScore: 20, authorityScore: 20, needScore: 20, timingScore: 20 },
  recommendation: 'Agendar proposta.',
  ...over,
});

const makeLead = (over: Partial<Lead> = {}): Lead => ({ id: 'lead-1', ...over }) as Lead;

function setup(props: Partial<ComponentProps<typeof LeadDetailDrawerBantSection>> = {}) {
  const handlers = {
    onToggleQual: vi.fn(),
    onQualDraftChange: vi.fn(),
    onSaveQualification: vi.fn(),
  };
  render(
    <LeadDetailDrawerBantSection
      lead={makeLead()}
      qualOpen={false}
      qualDraft={{} as LeadQualification}
      liveScore={makeScore()}
      savingQual={false}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

describe('LeadDetailDrawerBantSection', () => {
  beforeEach(() => vi.clearAllMocks());

  it('fechado e sem qualificação: mostra estado vazio e score do lead', () => {
    setup({ lead: makeLead({ score: 55, temperature: 'Morno' }) });
    expect(screen.getByText(/Nenhuma resposta BANT registrada/)).toBeInTheDocument();
    expect(screen.getByText('55/100')).toBeInTheDocument();
    expect(screen.getByText(/Morno/)).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('fechado sem score/temperatura no lead: usa o score ao vivo', () => {
    setup();
    expect(screen.getAllByText(/80\/100/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Quente/, { selector: 'b' })).toBeInTheDocument();
  });

  it('fechado com qualificação: lista respostas formatadas', () => {
    setup({
      lead: makeLead({ qualification: { budget: 'em_planejamento' } as LeadQualification }),
    });
    expect(screen.getByText('budget')).toBeInTheDocument();
    expect(screen.getByText('em planejamento')).toBeInTheDocument();
    expect(screen.queryByText(/Nenhuma resposta BANT/)).toBeNull();
  });

  it('botão alterna e dispara onToggleQual', () => {
    const h = setup();
    fireEvent.click(screen.getByRole('button', { name: /Editar BANT/ }));
    expect(h.onToggleQual).toHaveBeenCalledTimes(1);
  });

  it.each([
    [80, 'Quente'],
    [50, 'Morno'],
    [10, 'Frio'],
  ] as const)('aberto: score %i / %s renderiza medidor e recomendação', (score, temperature) => {
    setup({ qualOpen: true, liveScore: makeScore({ score, temperature }) });
    expect(screen.getByRole('button', { name: /Fechar/ })).toBeInTheDocument();
    expect(screen.getByText('💡 Agendar proposta.')).toBeInTheDocument();
    expect(screen.getAllByText(new RegExp(`${score}/100`)).length).toBeGreaterThan(0);
  });

  it('aberto: 4 selects rotulados e onChange propaga o draft', () => {
    const draft = { budget: 'aprovado' } as LeadQualification;
    const h = setup({ qualOpen: true, qualDraft: draft });
    expect(screen.getAllByRole('combobox')).toHaveLength(4);
    fireEvent.change(screen.getByLabelText(/Authority/), { target: { value: 'decisor_clevel' } });
    expect(h.onQualDraftChange).toHaveBeenCalledWith({
      budget: 'aprovado',
      authority: 'decisor_clevel',
    });
    expect((screen.getByLabelText(/Budget/) as HTMLSelectElement).value).toBe('aprovado');
  });

  it('aberto: salvar chama o callback', () => {
    const h = setup({ qualOpen: true });
    fireEvent.click(screen.getByRole('button', { name: /Salvar Matriz/ }));
    expect(h.onSaveQualification).toHaveBeenCalledTimes(1);
  });

  it('aberto em salvamento: botão de salvar não dispara callback', () => {
    const h = setup({ qualOpen: true, savingQual: true });
    fireEvent.click(screen.getByRole('button', { name: /Salvar Matriz/ }));
    expect(h.onSaveQualification).not.toHaveBeenCalled();
  });
});
