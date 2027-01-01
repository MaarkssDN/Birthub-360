import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { LuxuryHeaderHUD } from '@/features/landing/luxury/components/LuxuryHeaderHUD';
import { Landing360 } from '@/features/landing/pages/Landing360Impeccable';

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ currentUser: null, isPending: false, signOut: vi.fn() }),
}));

vi.mock('@/lib/soundEffects', () => ({
  SoundFX: { play: vi.fn() },
}));

vi.mock('@/lib/auth-client', () => ({
  authClient: {
    signIn: { email: vi.fn(), social: vi.fn() },
    signUp: { email: vi.fn() },
    requestPasswordReset: vi.fn(),
  },
}));

type Entry = { target: Element; isIntersecting: boolean };

class CapturingIO {
  static instances: CapturingIO[] = [];
  readonly observed: Element[] = [];
  constructor(
    private readonly cb: IntersectionObserverCallback,
    readonly options?: IntersectionObserverInit,
  ) {
    CapturingIO.instances.push(this);
  }
  observe(el: Element) {
    this.observed.push(el);
  }
  unobserve() {}
  disconnect() {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
  emit(entries: Entry[]) {
    this.cb(entries as IntersectionObserverEntry[], this as unknown as IntersectionObserver);
  }
}

const originalIO = window.IntersectionObserver;

/** Observer do scrollspy: o que observa exatamente os ids esperados. */
function scrollspyObserver(ids: string[]): CapturingIO {
  const found = CapturingIO.instances.find(
    (io) =>
      io.observed.length === ids.length && io.observed.every((el, i) => el.id === ids[i]),
  );
  if (!found) throw new Error(`scrollspy observer não encontrado para ${ids.join(',')}`);
  return found;
}

function entry(id: string, isIntersecting: boolean): Entry {
  return { target: document.getElementById(id) as Element, isIntersecting };
}

beforeEach(() => {
  CapturingIO.instances = [];
  window.IntersectionObserver = CapturingIO as unknown as typeof IntersectionObserver;
  window.history.replaceState(null, '', '/');
  window.scrollTo = vi.fn();
  Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 0 });
});

afterEach(() => {
  window.IntersectionObserver = originalIO;
  document.body.innerHTML = '';
});

describe('scrollspy Impeccable/Luxury (id4248)', () => {
  it('Luxury: aria-current acompanha a seção na faixa e o clique trava o voo', () => {
    for (const id of ['tese', 'orbita', 'motor', 'metricas']) {
      const section = document.createElement('section');
      section.id = id;
      document.body.appendChild(section);
    }
    render(
      <MemoryRouter>
        <LuxuryHeaderHUD />
      </MemoryRouter>,
    );
    const io = scrollspyObserver(['tese', 'orbita', 'motor', 'metricas']);

    act(() => io.emit([entry('orbita', true)]));
    expect(screen.getByRole('link', { name: 'Órbita 360º' })).toHaveAttribute(
      'aria-current',
      'location',
    );
    expect(screen.getByRole('link', { name: 'A Tese' })).not.toHaveAttribute('aria-current');

    // Clique em Métricas: seção intermediária do voo não rouba o estado.
    fireEvent.click(screen.getByRole('link', { name: 'Métricas' }));
    expect(screen.getByRole('link', { name: 'Métricas' })).toHaveAttribute(
      'aria-current',
      'location',
    );
    act(() => io.emit([entry('motor', true)]));
    expect(screen.getByRole('link', { name: 'Métricas' })).toHaveAttribute(
      'aria-current',
      'location',
    );
    expect(screen.getByRole('link', { name: 'Enxame IA' })).not.toHaveAttribute('aria-current');
  });

  it('Impeccable: header e rodapé marcam a seção atual', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <ThemeProvider>
          <Landing360 initialScreen="intro" />
        </ThemeProvider>
      </MemoryRouter>,
    );
    const io = scrollspyObserver(['modules', 'how', 'security']);

    act(() => io.emit([entry('how', true)]));
    const links = screen.getAllByRole('link', { name: 'Como funciona' });
    expect(links.length).toBeGreaterThanOrEqual(2);
    for (const link of links) {
      expect(link).toHaveAttribute('aria-current', 'location');
    }
    for (const link of screen.getAllByRole('link', { name: 'Módulos' })) {
      expect(link).not.toHaveAttribute('aria-current');
    }

    const securityLink = screen
      // Merge com patch links: nome acessível do header é diferenciado.
      .getAllByRole('link', { name: 'Segurança da plataforma' })
      .find((link) => link.getAttribute('href') === '#security') as HTMLElement;
    fireEvent.click(securityLink);
    expect(securityLink).toHaveAttribute(
      'aria-current',
      'location',
    );
  });
});
