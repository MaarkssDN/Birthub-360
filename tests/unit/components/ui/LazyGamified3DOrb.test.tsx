import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LazyGamified3DOrb } from '@/components/ui/LazyGamified3DOrb';

const motionState = vi.hoisted(() => ({ reduce: false }));

vi.mock('framer-motion', () => ({
  useReducedMotion: () => motionState.reduce,
}));

// O stub global de IntersectionObserver (tests/mocks/setup.ts) nunca dispara;
// aqui o orb precisa de um que reporte interseção ao observar.
function stubIntersectionObserver(isIntersecting: boolean) {
  class Stub {
    constructor(private callback: IntersectionObserverCallback) {}
    observe() {
      this.callback(
        [{ isIntersecting } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver,
      );
    }
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  }
  vi.stubGlobal('IntersectionObserver', Stub);
}

beforeEach(() => stubIntersectionObserver(true));

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  motionState.reduce = false;
  vi.restoreAllMocks();
});

const fakeOrb = () => <div data-testid="orb-real" />;

describe('LazyGamified3DOrb', () => {
  it('mostra fallback honesto enquanto carrega e troca pelo orb real com selo 3D', async () => {
    const loadOrb = vi.fn(async () => ({ Gamified3DOrb: fakeOrb }));
    render(<LazyGamified3DOrb size={76} loadOrb={loadOrb} />);

    const fallback = screen.getByTestId('gamified-orb-fallback');
    expect(fallback).toHaveAttribute('data-orb-state', 'loading');
    expect(fallback).toHaveStyle({ width: '76px', height: '76px' });
    expect(screen.queryByText('3D')).not.toBeInTheDocument();

    expect(await screen.findByTestId('orb-real')).toBeInTheDocument();
    expect(screen.getByText('3D')).toBeInTheDocument();
    expect(screen.queryByTestId('gamified-orb-fallback')).not.toBeInTheDocument();
    expect(loadOrb).toHaveBeenCalledTimes(1);
  });

  it('longe do viewport não baixa nada e mostra fallback estático', async () => {
    stubIntersectionObserver(false);
    const loadOrb = vi.fn(async () => ({ Gamified3DOrb: fakeOrb }));
    render(<LazyGamified3DOrb size={76} loadOrb={loadOrb} />);

    expect(screen.getByTestId('gamified-orb-fallback')).toHaveAttribute(
      'data-orb-state',
      'static',
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(loadOrb).not.toHaveBeenCalled();
  });

  it('com prefers-reduced-motion não baixa o three.js: fallback estático sem selo 3D', async () => {
    motionState.reduce = true;
    const loadOrb = vi.fn(async () => ({ Gamified3DOrb: fakeOrb }));
    render(<LazyGamified3DOrb size={76} loadOrb={loadOrb} />);

    const fallback = screen.getByTestId('gamified-orb-fallback');
    expect(fallback).toHaveAttribute('data-orb-state', 'static');
    expect(fallback).toHaveAccessibleName('Cristal de energia (versão estática, sem 3D)');
    expect(screen.queryByText('3D')).not.toBeInTheDocument();
    // Dá tempo de um import indevido aparecer antes de afirmar que não houve.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(loadOrb).not.toHaveBeenCalled();
    expect(screen.queryByTestId('orb-real')).not.toBeInTheDocument();
  });

  it('falha ao baixar o chunk cai no fallback estático, sem selo 3D', async () => {
    const loadOrb = vi.fn(async () => {
      throw new Error('chunk indisponível');
    });
    render(<LazyGamified3DOrb size={76} loadOrb={loadOrb} />);

    const fallback = await screen.findByTestId('gamified-orb-fallback');
    await vi.waitFor(() => expect(fallback).toHaveAttribute('data-orb-state', 'error'));
    expect(fallback).toHaveAccessibleName('Cristal de energia (versão estática, sem 3D)');
    expect(screen.queryByText('3D')).not.toBeInTheDocument();
  });

  it('falha de render do orb (ex.: WebGL) cai no fallback em vez de quebrar o widget', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const BrokenOrb = () => {
      throw new Error('WebGL indisponível');
    };
    const loadOrb = vi.fn(async () => ({ Gamified3DOrb: BrokenOrb }));
    render(<LazyGamified3DOrb size={76} loadOrb={loadOrb} />);

    // O nó do fallback é recriado após o throw — re-consultar a cada tentativa.
    await vi.waitFor(() =>
      expect(screen.getByTestId('gamified-orb-fallback')).toHaveAttribute(
        'data-orb-state',
        'error',
      ),
    );
    expect(screen.queryByText('3D')).not.toBeInTheDocument();
  });
});

describe('guarda estática C57 — three.js fora do caminho bloqueante', () => {
  const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

  it('GamificationWidget não importa Gamified3DOrb estaticamente', () => {
    const src = read('src/components/ui/GamificationWidget.tsx');
    expect(src).not.toMatch(/from '\.\/Gamified3DOrb\.js'/);
    expect(src).toContain("from './LazyGamified3DOrb.js'");
  });

  it('LazyGamified3DOrb só alcança o orb por import dinâmico', () => {
    const src = read('src/components/ui/LazyGamified3DOrb.tsx');
    expect(src).not.toMatch(/from '\.\/Gamified3DOrb\.js'/);
    expect(src).toContain("import('./Gamified3DOrb.js')");
  });

  it('ProspectingHub não importa GamificationWidget estaticamente', () => {
    const src = read('src/features/prospecting/components/ProspectingHub.tsx');
    expect(src).not.toMatch(/import \{ GamificationWidget \} from/);
    expect(src).toContain("import('../../../components/ui/GamificationWidget.js')");
  });
});
