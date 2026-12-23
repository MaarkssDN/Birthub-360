// @vitest-environment jsdom
// Title/description por rota pública (id4358, Tina 39 H30).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  applyPublicRouteMeta,
  DEFAULT_ROUTE_META,
  resolvePublicRouteMeta,
} from '../../src/lib/public-route-meta.js';

function description(): string | null {
  return document.head
    .querySelector('meta[name="description"]')
    ?.getAttribute('content') ?? null;
}

beforeEach(() => {
  document.head.innerHTML = '';
  document.title = '';
});

afterEach(() => {
  document.head.innerHTML = '';
  document.title = '';
});

describe('resolvePublicRouteMeta', () => {
  it('home e variantes usam o meta padrão do index.html', () => {
    for (const path of ['/', '/welcome', '/landing-new', '/welcome/']) {
      expect(resolvePublicRouteMeta(path)).toEqual(DEFAULT_ROUTE_META);
    }
  });

  it('rotas públicas têm title/description próprios', () => {
    expect(resolvePublicRouteMeta('/privacy')?.title).toContain('Privacidade');
    expect(resolvePublicRouteMeta('/terms')?.title).toContain('Termos');
    expect(resolvePublicRouteMeta('/login')?.title).toContain('Entrar');
    expect(resolvePublicRouteMeta('/reset-password')?.title).toContain('senha');
    expect(resolvePublicRouteMeta('/privacidade/dsr/verificar')?.title).toContain(
      'solicitação de dados',
    );
    expect(resolvePublicRouteMeta('/privacidade/dsr/acompanhamento')?.title).toContain(
      'solicitação de dados',
    );
  });

  it('/book/:slug é genérico, sem inventar anfitrião', () => {
    const meta = resolvePublicRouteMeta('/book/maria-silva');
    expect(meta?.title).toContain('Agendar horário');
    expect(meta?.title).not.toContain('maria');
    expect(resolvePublicRouteMeta('/book')).toBeNull();
    expect(resolvePublicRouteMeta('/book/a/b')).toBeNull();
  });

  it('rotas privadas retornam null (título é do MainLayout)', () => {
    for (const path of ['/app', '/app/crm', '/hub', '/setup', '/social-selling']) {
      expect(resolvePublicRouteMeta(path)).toBeNull();
    }
  });
});

describe('applyPublicRouteMeta', () => {
  it('aplica title e cria a meta description quando ausente', () => {
    applyPublicRouteMeta('/privacy');
    expect(document.title).toContain('Privacidade');
    expect(description()).toContain('dados pessoais');
  });

  it('sair da landing para /privacy não mantém o título anterior', () => {
    document.title = 'Birth Hub 360° · Revenue Command Center & Multi-CRM';
    applyPublicRouteMeta('/privacy');
    expect(document.title).toBe('Política de Privacidade | Birth Hub 360°');
    applyPublicRouteMeta('/');
    expect(document.title).toBe(DEFAULT_ROUTE_META.title);
    expect(description()).toBe(DEFAULT_ROUTE_META.description);
  });

  it('rota privada não toca o título e restaura a description padrão', () => {
    applyPublicRouteMeta('/login');
    document.title = 'Pipeline CRM — Birth Hub 360°';
    applyPublicRouteMeta('/app/crm');
    expect(document.title).toBe('Pipeline CRM — Birth Hub 360°');
    expect(description()).toBe(DEFAULT_ROUTE_META.description);
  });

  it('og:/twitter: existentes acompanham; nenhum é criado', () => {
    const og = document.createElement('meta');
    og.setAttribute('property', 'og:title');
    og.setAttribute('content', 'antigo');
    document.head.appendChild(og);
    applyPublicRouteMeta('/terms');
    expect(og.getAttribute('content')).toContain('Termos');
    expect(document.head.querySelector('meta[name="twitter:title"]')).toBeNull();
  });
});
