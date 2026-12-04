// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react';
import { type ComponentProps, createRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lead } from '../../../../types/index.js';
import { LeadDetailDrawerHeader } from '../LeadDetailDrawerHeader.js';

vi.mock('../../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

const owners = [
  { id: 'u1', name: 'Ana Teste' },
  { id: 'u2', name: 'Beto Teste' },
];

function setup(
  lead: Record<string, unknown> = {},
  props: Partial<ComponentProps<typeof LeadDetailDrawerHeader>> = {},
) {
  const handlers = { onStatusChange: vi.fn(), onOwnerChange: vi.fn(), onClose: vi.fn() };
  const fullLead = { id: 'l1', status: 'Novo', ...lead } as unknown as Lead;
  render(
    <LeadDetailDrawerHeader
      lead={fullLead}
      company={fullLead.company}
      owners={owners}
      savingOwner={false}
      titleId="drawer-title"
      closeButtonRef={createRef<HTMLButtonElement>()}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

describe('LeadDetailDrawerHeader', () => {
  beforeEach(() => vi.clearAllMocks());

  it('título usa nome fantasia, razão social e temperatura', () => {
    setup({
      company: { tradeName: 'Empresa Alfa', legalName: 'Alfa Ltda' },
      temperature: 'Quente',
    });
    expect(screen.getByRole('heading', { name: 'Empresa Alfa' })).toHaveAttribute(
      'id',
      'drawer-title',
    );
    expect(screen.getByText('Alfa Ltda')).toBeInTheDocument();
    expect(screen.getByText(/Quente/)).toBeInTheDocument();
  });

  it('sem empresa usa o nome do contato', () => {
    setup({ contact: { name: 'Carla Teste' } });
    expect(screen.getByRole('heading', { name: 'Carla Teste' })).toBeInTheDocument();
  });

  it('sem empresa nem contato: "Lead sem nome"', () => {
    setup();
    expect(screen.getByRole('heading', { name: 'Lead sem nome' })).toBeInTheDocument();
  });

  it('fechar chama onClose e o botão tem nome acessível', () => {
    const h = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar detalhes do lead' }));
    expect(h.onClose).toHaveBeenCalledTimes(1);
  });

  it('select de status é rotulado e propaga a mudança', () => {
    const h = setup();
    const select = screen.getByLabelText('Status do Funil') as HTMLSelectElement;
    const other = Array.from(select.options).find((o) => o.value !== select.value);
    expect(other).toBeDefined();
    fireEvent.change(select, { target: { value: other?.value } });
    expect(h.onStatusChange).toHaveBeenCalledWith(other?.value);
  });

  it('select de responsável resolve o id pelo nome e propaga mudança', () => {
    const h = setup({ owner: 'Beto Teste' });
    const select = screen.getByLabelText('Responsável') as HTMLSelectElement;
    expect(select.value).toBe('u2');
    fireEvent.change(select, { target: { value: 'u1' } });
    expect(h.onOwnerChange).toHaveBeenCalledWith('u1');
  });

  it('sem responsável: valor vazio; salvando desabilita o select', () => {
    setup({}, { savingOwner: true });
    const select = screen.getByLabelText('Responsável') as HTMLSelectElement;
    expect(select.value).toBe('');
    expect(select).toBeDisabled();
  });
});
