import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));
// jsdom não mede o contêiner: virtualizador real renderizaria 0 linhas.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * 48,
        size: 48,
      })),
    getTotalSize: () => count * 48,
  }),
}));

import { BentoCard } from '../bento/BentoCard.js';
import { ContextualTip } from '../ContextualTip.js';
import { VirtualTable } from '../VirtualTable.js';

afterEach(() => cleanup());

describe('TecladoFoco (armadilhas de teclado/foco)', () => {
  it('BentoCard com tilt+onClick mantém botão focável com Enter/Espaço', () => {
    const onClick = vi.fn();
    render(
      <BentoCard tilt onClick={onClick}>
        Cartão sintético
      </BentoCard>,
    );
    const card = screen.getByRole('button');
    expect(card.tabIndex).toBe(0);
    expect(card.className).toContain('focus-visible:ring-2');
    fireEvent.keyDown(card, { key: 'Enter' });
    fireEvent.keyDown(card, { key: ' ' });
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('VirtualTable: Espaço em controle interno não dispara a linha; na linha dispara', () => {
    const onRowClick = vi.fn();
    render(
      <VirtualTable
        ariaLabel="Empresas sintéticas"
        data={[{ id: '1', nome: 'Alfa' }]}
        columns={[
          {
            key: 'nome',
            header: 'Nome',
            render: (r) => <button type="button">Abrir {r.nome}</button>,
          },
        ]}
        getRowKey={(r) => r.id}
        height={200}
        onRowClick={onRowClick}
      />,
    );
    fireEvent.keyDown(screen.getByRole('button', { name: 'Abrir Alfa' }), { key: ' ' });
    expect(onRowClick).not.toHaveBeenCalled();
    const row = screen.getByRole('row', { name: /Alfa/ });
    expect(row.className).toContain('focus-visible:ring-inset');
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });

  it('ContextualTip: dispensar move o foco p/ o próximo focável, não p/ o body', () => {
    render(
      <div>
        <ContextualTip id="t-foco" title="Dica sintética" description="Detalhe" />
        <button type="button">Depois da dica</button>
      </div>,
    );
    const close = screen.getByRole('button', { name: 'Fechar dica' });
    close.focus();
    fireEvent.click(close);
    expect(screen.queryByText('Dica sintética')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Depois da dica' }));
  });
});
