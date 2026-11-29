// @vitest-environment jsdom
/**
 * Cobertura do PR #549 para as seções do LeadDetailDrawer (SonarCloud:
 * BantSection 22, Header 17, ProfileSections 19 linhas descobertas).
 * Componentes puramente presentacionais — mocks apenas de SoundFX e ícones.
 */
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  LeadCompanySection,
  LeadContactSection,
} from '../../../../src/features/crm/components/LeadDetailDrawerProfileSections.js';
import { LeadDetailDrawerBantSection } from '../../../../src/features/crm/components/LeadDetailDrawerBantSection.js';
import { LeadDetailDrawerHeader } from '../../../../src/features/crm/components/LeadDetailDrawerHeader.js';
import { LeadDetailDrawerNotesSection } from '../../../../src/features/crm/components/LeadDetailDrawerNotesSection.js';
import { LeadDetailDrawerBitrixSection } from '../../../../src/features/crm/components/LeadDetailDrawerBitrixSection.js';
import type { LeadScoreResult } from '../../../../src/features/crm/domain/leadScoreCalculator.js';
import type { Lead } from '../../../../src/types/index.js';

vi.mock('../../../../src/lib/soundEffects.js', () => ({
  SoundFX: { play: vi.fn() },
}));
vi.mock('../../../../src/lib/soundEffects', () => ({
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
    title: 'Lead teste',
    amount: 10000,
    probability: 50,
    score: 80,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Lead;
}

const liveScore: LeadScoreResult = {
  score: 72,
  temperature: 'Quente',
  breakdown: { budgetScore: 20, authorityScore: 18, needScore: 17, timingScore: 17 },
  recommendation: 'Priorize contato imediato.',
};

describe('LeadDetailDrawerHeader', () => {
  const baseProps = {
    lead: makeLead({ temperature: 'Quente', owner: 'Vendedor X' }),
    company: {
      tradeName: 'Transportes Silva',
      legalName: 'Silva Transportes LTDA',
    } as Lead['company'],
    owners: [
      { id: 'u1', name: 'Vendedor X' },
      { id: 'u2', name: 'Vendedor Y' },
    ],
    savingOwner: false,
    titleId: 'drawer-title',
    closeButtonRef: createRef<HTMLButtonElement>(),
    onStatusChange: vi.fn(),
    onOwnerChange: vi.fn(),
    onClose: vi.fn(),
  };

  it('renderiza nome da empresa, temperatura e selects de status/owner', () => {
    render(<LeadDetailDrawerHeader {...baseProps} />);
    expect(screen.getByText('Transportes Silva')).toBeInTheDocument();
    expect(screen.getByText('Silva Transportes LTDA')).toBeInTheDocument();
    expect(screen.getByText(/Quente/)).toBeInTheDocument();
    // selects existem com os status do funil
    const statusSelect = screen.getByLabelText('Status do Funil');
    expect(statusSelect).toHaveValue('Lead Recebido');
    const ownerSelect = screen.getByLabelText('Responsável');
    expect(ownerSelect).toHaveValue('u1');
  });

  it('dispara onStatusChange, onOwnerChange e onClose', async () => {
    const user = userEvent.setup();
    const onStatusChange = vi.fn();
    const onOwnerChange = vi.fn();
    const onClose = vi.fn();
    render(
      <LeadDetailDrawerHeader
        {...baseProps}
        onStatusChange={onStatusChange}
        onOwnerChange={onOwnerChange}
        onClose={onClose}
      />,
    );
    await user.selectOptions(screen.getByLabelText('Status do Funil'), 'Convertido em Oportunidade');
    expect(onStatusChange).toHaveBeenCalledWith('Convertido em Oportunidade');
    await user.selectOptions(screen.getByLabelText('Responsável'), 'u2');
    expect(onOwnerChange).toHaveBeenCalledWith('u2');
    await user.click(screen.getByRole('button', { name: /Fechar detalhes do lead/i }));
    expect(onClose).toHaveBeenCalled();
  });

  it('mostra spinner e desabilita owner select enquanto savingOwner', () => {
    render(<LeadDetailDrawerHeader {...baseProps} savingOwner />);
    expect(screen.getByLabelText('Responsável')).toBeDisabled();
  });

  it('cai para nome do contato e "Lead sem nome" quando não há empresa', () => {
    const { rerender } = render(
      <LeadDetailDrawerHeader
        {...baseProps}
        company={undefined}
        lead={makeLead({ contact: { name: 'Maria Souza' } as Lead['contact'] })}
      />,
    );
    expect(screen.getByText('Maria Souza')).toBeInTheDocument();

    rerender(
      <LeadDetailDrawerHeader {...baseProps} company={undefined} lead={makeLead()} />,
    );
    expect(screen.getByText('Lead sem nome')).toBeInTheDocument();
  });
});

describe('LeadDetailDrawerBantSection', () => {
  const baseProps = {
    lead: makeLead({ score: 55, temperature: 'Morno' }),
    qualOpen: false,
    qualDraft: {},
    liveScore,
    savingQual: false,
    onToggleQual: vi.fn(),
    onQualDraftChange: vi.fn(),
    onSaveQualification: vi.fn(),
  };

  it('modo fechado mostra score atual e temperatura do lead', () => {
    render(<LeadDetailDrawerBantSection {...baseProps} />);
    expect(screen.getByText('Score Atual:')).toBeInTheDocument();
    expect(screen.getByText('55/100')).toBeInTheDocument();
    expect(screen.getByText(/Morno/)).toBeInTheDocument();
    expect(screen.getByText(/Nenhuma resposta BANT registrada/)).toBeInTheDocument();
  });

  it('modo fechado lista respostas BANT existentes formatadas', () => {
    render(
      <LeadDetailDrawerBantSection
        {...baseProps}
        lead={makeLead({ qualification: { budget: 'aprovado', timing: 'imediato_30d' } })}
      />,
    );
    expect(screen.getByText('budget')).toBeInTheDocument();
    expect(screen.getByText('aprovado')).toBeInTheDocument();
    expect(screen.getByText('imediato 30d')).toBeInTheDocument();
  });

  it('toggle abre editor BANT com score meter e selects de grupo', async () => {
    const user = userEvent.setup();
    const onToggleQual = vi.fn();
    const onQualDraftChange = vi.fn();
    const { rerender } = render(
      <LeadDetailDrawerBantSection {...baseProps} onToggleQual={onToggleQual} />,
    );
    await user.click(screen.getByText('Editar BANT'));
    expect(onToggleQual).toHaveBeenCalled();

    rerender(
      <LeadDetailDrawerBantSection
        {...baseProps}
        qualOpen
        qualDraft={{ budget: 'aprovado' }}
        onQualDraftChange={onQualDraftChange}
      />,
    );
    expect(screen.getByText(/Lead Score:/)).toBeInTheDocument();
    expect(screen.getByText('72')).toBeInTheDocument();
    expect(screen.getByText(/Priorize contato imediato/)).toBeInTheDocument();

    const budgetSelect = screen.getByLabelText(/Budget \/ Orçamento/);
    expect(budgetSelect).toHaveValue('aprovado');
    await user.selectOptions(budgetSelect, 'sem_verba');
    expect(onQualDraftChange).toHaveBeenCalledWith({ budget: 'sem_verba' });

    // demais grupos renderizam
    expect(screen.getByLabelText(/Authority/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Need \/ Dores/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Timing/)).toBeInTheDocument();
  });

  it('botão salvar dispara onSaveQualification e mostra loading', async () => {
    const user = userEvent.setup();
    const onSaveQualification = vi.fn();
    const { rerender } = render(
      <LeadDetailDrawerBantSection
        {...baseProps}
        qualOpen
        onSaveQualification={onSaveQualification}
      />,
    );
    await user.click(screen.getByText(/Salvar Matriz & Atualizar Score/));
    expect(onSaveQualification).toHaveBeenCalled();

    rerender(
      <LeadDetailDrawerBantSection
        {...baseProps}
        qualOpen
        savingQual
        onSaveQualification={onSaveQualification}
      />,
    );
    const btn = screen.getByText(/Salvar Matriz & Atualizar Score/).closest('button');
    expect(btn).toBeDisabled();
  });
});

describe('LeadCompanySection / LeadContactSection', () => {
  it('renderiza todos os campos da empresa incluindo website, capital e tecnologias', () => {
    render(
      <LeadCompanySection
        company={
          {
            legalName: 'Silva Transportes LTDA',
            tradeName: 'Silva',
            cnpj: '12.345.678/0001-90',
            segment: 'Logística',
            employeeCount: 250,
            website: 'silva.com.br',
            enrichmentStatus: 'Enriquecido',
            enrichmentSource: 'Receita',
            capitalSocial: 1500000,
            googleRating: 4.7,
            googleReviewsCount: 120,
            technologies: ['TMS', 'ERP', 'Rastreador'],
          } as never
        }
      />,
    );
    expect(screen.getByText('12.345.678/0001-90')).toBeInTheDocument();
    expect(screen.getByText('Logística')).toBeInTheDocument();
    expect(screen.getByText('250')).toBeInTheDocument();
    const link = screen.getByText('silva.com.br').closest('a');
    expect(link).toHaveAttribute('href', 'https://silva.com.br');
    expect(screen.getByText(/Enriquecido \(Receita\)/)).toBeInTheDocument();
    expect(screen.getByText(/R\$\s*1\.500\.000,00/)).toBeInTheDocument();
    expect(screen.getByText(/★ 4\.7 \(120 avaliações\)/)).toBeInTheDocument();
    expect(screen.getByText('TMS')).toBeInTheDocument();
    expect(screen.getByText('ERP')).toBeInTheDocument();
  });

  it('omite campos ausentes e limita tecnologias a 8', () => {
    const techs = Array.from({ length: 12 }, (_, i) => `tech${i}`);
    const { container } = render(
      <LeadCompanySection
        company={{ legalName: 'X', tradeName: 'X', technologies: techs } as never}
      />,
    );
    expect(screen.queryByText('CNPJ')).not.toBeInTheDocument();
    expect(container.querySelectorAll('.flex.flex-wrap span').length).toBeLessThanOrEqual(8);
    expect(screen.queryByText('tech8')).not.toBeInTheDocument();
  });

  it('website já com http não duplica protocolo', () => {
    render(
      <LeadCompanySection
        company={{ legalName: 'X', tradeName: 'X', website: 'http://x.com' } as never}
      />,
    );
    expect(screen.getByText('http://x.com').closest('a')).toHaveAttribute('href', 'http://x.com');
  });

  it('status de enriquecimento Enriquecendo usa cor âmbar', () => {
    render(
      <LeadCompanySection
        company={{ legalName: 'X', tradeName: 'X', enrichmentStatus: 'Enriquecendo' } as never}
      />,
    );
    const el = screen.getByText('Enriquecendo');
    expect(el.className).toContain('text-amber-500');
  });

  it('LeadContactSection renderiza nome, role, email e telefone', () => {
    render(
      <LeadContactSection
        contact={
          {
            name: 'João Silva',
            role: 'Diretor',
            email: 'joao@x.com',
            phone: '+5511999',
          } as never
        }
      />,
    );
    expect(screen.getByText('João Silva')).toBeInTheDocument();
    expect(screen.getByText('Diretor')).toBeInTheDocument();
    expect(screen.getByText('joao@x.com').closest('a')).toHaveAttribute('href', 'mailto:joao@x.com');
    expect(screen.getByText('+5511999').closest('a')).toHaveAttribute('href', 'tel:+5511999');
  });
});

describe('LeadDetailDrawerNotesSection', () => {
  it('renderiza notas e dispara onNoteTextChange/onAddNote', async () => {
    const user = userEvent.setup();
    const onNoteTextChange = vi.fn();
    const onAddNote = vi.fn((e) => e.preventDefault());
    const lead = makeLead({
      internalNotes: [
        { id: 'n1', content: 'Ligou e pediu proposta', author: 'u', leadId: 'lead-1', companyId: null, contactId: null, createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01') } as never,
      ],
    });
    render(
      <LeadDetailDrawerNotesSection
        lead={lead}
        noteText="nova nota"
        savingNote={false}
        onNoteTextChange={onNoteTextChange}
        onAddNote={onAddNote}
      />,
    );
    expect(screen.getByText('Ligou e pediu proposta')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Adicionar uma observação...'), {
      target: { value: 'abc' },
    });
    expect(onNoteTextChange).toHaveBeenCalledWith('abc');

    await user.click(screen.getByRole('button', { name: /Adicionar Nota/i }));
    expect(onAddNote).toHaveBeenCalled();
  });

  it('botão desabilitado sem texto ou salvando', () => {
    const { rerender } = render(
      <LeadDetailDrawerNotesSection
        lead={makeLead()}
        noteText="  "
        savingNote={false}
        onNoteTextChange={vi.fn()}
        onAddNote={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /Adicionar Nota/i })).toBeDisabled();

    rerender(
      <LeadDetailDrawerNotesSection
        lead={makeLead()}
        noteText="texto"
        savingNote
        onNoteTextChange={vi.fn()}
        onAddNote={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /Adicionar Nota/i })).toBeDisabled();
  });
});

describe('LeadDetailDrawerBitrixSection', () => {
  it('mostra "Não sincronizado" sem IDs Bitrix', () => {
    render(<LeadDetailDrawerBitrixSection lead={makeLead()} />);
    expect(screen.getByText('Não sincronizado no Bitrix')).toBeInTheDocument();
  });

  it('mostra sincronizado com bitrixLeadId e data', () => {
    render(
      <LeadDetailDrawerBitrixSection
        lead={makeLead({
          bitrixLeadId: 'b123',
          bitrixSyncedAt: new Date('2026-03-10T12:00:00'),
        })}
      />,
    );
    expect(screen.getByText(/Sincronizado \(#b123\)/)).toBeInTheDocument();
    expect(screen.getByText(/10\/03\/2026/)).toBeInTheDocument();
  });

  it('usa bitrixDealId quando não há leadId e exibe erro de sync', () => {
    render(
      <LeadDetailDrawerBitrixSection
        lead={makeLead({ bitrixDealId: 'd9', bitrixSyncError: 'timeout' })}
      />,
    );
    expect(screen.getByText(/Sincronizado \(#d9\)/)).toBeInTheDocument();
    expect(screen.getByText(/Falha na sincronização: timeout/)).toBeInTheDocument();
  });
});
