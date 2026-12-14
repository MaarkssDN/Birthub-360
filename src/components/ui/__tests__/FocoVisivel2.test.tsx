import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

import { BlockedState } from '../BlockedState.js';
import { Card } from '../Card.js';
import { CopyButton } from '../CopyButton.js';

afterEach(cleanup);

describe('foco visível restante — anel no token focus-ring, não ciano cru', () => {
  it('BlockedState e CopyButton: ring-focus-ring (contraste AA no tema claro)', () => {
    render(
      <>
        <BlockedState
          title="Bloqueado sintético"
          description="Motivo sintético"
          actionLabel="Solicitar acesso"
          onAction={() => {}}
        />
        <CopyButton value="texto sintético" />
      </>,
    );
    for (const botao of [
      screen.getByRole('button', { name: 'Solicitar acesso' }),
      screen.getByRole('button', { name: /Copiar/ }),
    ]) {
      expect(botao.className).toContain('focus-visible:ring-focus-ring');
      expect(botao.className).not.toContain('focus-visible:ring-brand');
    }
  });

  it('Card interativo: anel explícito além do baseline global', () => {
    render(<Card onClick={() => {}}>Cartão sintético clicável</Card>);
    const card = screen.getByRole('button', { name: /Cartão sintético/ });
    expect(card.className).toContain('focus-visible:ring-2');
    expect(card.className).toContain('focus-visible:ring-focus-ring');
  });
});
