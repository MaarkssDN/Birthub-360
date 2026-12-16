import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

import { ChannelDonut } from '../ChannelDonut.js';
import { FunnelBars } from '../FunnelBars.js';

afterEach(cleanup);

describe('zoom/reflow — sem largura fixa que estoure 320px', () => {
  it('ChannelDonut: legenda encolhe abaixo de 220px e rótulo truncado tem title', () => {
    const rotulo = 'Canal de aquisição muito longo sintético';
    const { container } = render(<ChannelDonut data={{ [rotulo]: 3 }} totalLabel="atividades" />);
    const legenda = container.querySelector('ul');
    expect(legenda?.className).toContain('min-w-[min(220px,100%)]');
    const item = screen.getByTitle(rotulo);
    expect(item.className).toContain('min-w-0');
    expect(item.className).toContain('truncate');
  });

  it('FunnelBars: coluna do rótulo é minmax(0,140px) e truncado tem title', () => {
    const rotulo = 'Etapa do funil com nome bem longo sintético';
    const { container } = render(<FunnelBars items={[{ id: 'a', label: rotulo, value: 5 }]} />);
    const li = container.querySelector('li');
    expect(li?.className).toContain('grid-cols-[minmax(0,140px)_minmax(0,1fr)_44px]');
    expect(screen.getByTitle(rotulo).className).toContain('min-w-0');
  });
});
