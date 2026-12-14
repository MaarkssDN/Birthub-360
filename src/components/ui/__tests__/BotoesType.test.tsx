import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

import { Button } from '../Button.js';

afterEach(() => cleanup());

describe('BotoesType', () => {
  it('Button: type="button" por padrão (sem submit acidental em form)', () => {
    render(
      <form>
        <Button>Ação sintética</Button>
      </form>,
    );
    expect(screen.getByRole('button', { name: 'Ação sintética' }).getAttribute('type')).toBe(
      'button',
    );
  });

  it('Button: type="submit" explícito é preservado', () => {
    render(<Button type="submit">Enviar sintético</Button>);
    expect(screen.getByRole('button', { name: 'Enviar sintético' }).getAttribute('type')).toBe(
      'submit',
    );
  });

  it('Button asChild: não injeta type no filho (link)', () => {
    render(
      <Button asChild>
        <a href="/sintetico">Link sintético</a>
      </Button>,
    );
    expect(screen.getByRole('link', { name: 'Link sintético' }).hasAttribute('type')).toBe(false);
  });
});
