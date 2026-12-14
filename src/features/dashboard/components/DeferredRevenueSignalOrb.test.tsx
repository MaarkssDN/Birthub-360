import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./RevenueSignalOrb.js', () => ({
  RevenueSignalOrb: (props: { closedThisMonth: number }) => (
    <div>orb-{props.closedThisMonth}</div>
  ),
}));

import { DeferredRevenueSignalOrb } from './DeferredRevenueSignalOrb.js';

const props = { conversionRate: 10, pendingActivities: 2, closedThisMonth: 5 };

describe('DeferredRevenueSignalOrb', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fora da tela mantém placeholder sem carregar o orb', () => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    render(<DeferredRevenueSignalOrb {...props} />);
    expect(screen.getByTestId('revenue-signal-orb')).toBeTruthy();
    expect(screen.queryByText('orb-5')).toBeNull();
  });

  it('ao intersectar carrega o orb com as props reais', async () => {
    let callback: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: typeof callback) {
          callback = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    render(<DeferredRevenueSignalOrb {...props} />);
    act(() => callback?.([{ isIntersecting: true }]));
    expect(await screen.findByText('orb-5')).toBeTruthy();
  });

  it('entrada não intersectando mantém placeholder', () => {
    let callback: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: typeof callback) {
          callback = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    render(<DeferredRevenueSignalOrb {...props} />);
    act(() => callback?.([{ isIntersecting: false }]));
    expect(screen.queryByText('orb-5')).toBeNull();
  });

  it('desmontar desconecta o observer', () => {
    const disconnect = vi.fn();
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect = disconnect;
      },
    );
    const { unmount } = render(<DeferredRevenueSignalOrb {...props} />);
    unmount();
    expect(disconnect).toHaveBeenCalled();
  });

  it('intersectar com zeros carrega orb zerado', async () => {
    let callback: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: typeof callback) {
          callback = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    render(<DeferredRevenueSignalOrb conversionRate={0} pendingActivities={0} closedThisMonth={0} />);
    act(() => callback?.([{ isIntersecting: true }]));
    expect(await screen.findByText('orb-0')).toBeTruthy();
  });

  it('montar observa o placeholder', () => {
    const observe = vi.fn();
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe = observe;
        disconnect() {}
      },
    );
    render(<DeferredRevenueSignalOrb {...props} />);
    expect(observe).toHaveBeenCalled();
  });

  it('intersectar com um carrega orb-1', async () => {
    let callback: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: typeof callback) {
          callback = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    render(<DeferredRevenueSignalOrb conversionRate={1} pendingActivities={1} closedThisMonth={1} />);
    act(() => callback?.([{ isIntersecting: true }]));
    expect(await screen.findByText('orb-1')).toBeTruthy();
  });

  it('sem IntersectionObserver carrega direto', async () => {
    // @ts-expect-error removendo a API para simular navegador sem suporte
    delete window.IntersectionObserver;
    render(<DeferredRevenueSignalOrb {...props} />);
    expect(await screen.findByText('orb-5')).toBeTruthy();
  });
});
