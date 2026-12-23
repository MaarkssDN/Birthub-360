import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync('index.html', 'utf8');
const meta = (attr: string, key: string) =>
  html.match(new RegExp(`<meta ${attr}="${key}"\\s+content="([^"]*)"`))?.[1];

describe('metas iOS PWA + OG/Twitter (id4189)', () => {
  it('iOS PWA: capable, status-bar e título curto do manifest', () => {
    expect(meta('name', 'mobile-web-app-capable')).toBe('yes');
    expect(meta('name', 'apple-mobile-web-app-capable')).toBe('yes');
    expect(meta('name', 'apple-mobile-web-app-status-bar-style')).toBe('default');
    // short_name do manifest em vite.config.ts — não inventar outro nome
    expect(readFileSync('vite.config.ts', 'utf8')).toContain("short_name: 'Birth Hub 360'");
    expect(meta('name', 'apple-mobile-web-app-title')).toBe('Birth Hub 360');
    expect(meta('name', 'application-name')).toBe('Birth Hub 360');
  });

  it('OG/Twitter reaproveitam título e descrição já publicados', () => {
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1];
    const description = meta('name', 'description');
    expect(title).toBeTruthy();
    expect(description).toBeTruthy();
    expect(meta('property', 'og:type')).toBe('website');
    expect(meta('property', 'og:site_name')).toBe('Birth Hub 360');
    expect(meta('property', 'og:locale')).toBe('pt_BR');
    expect(meta('property', 'og:title')?.replace('&amp;', '&')).toBe(title);
    expect(meta('property', 'og:description')).toBe(description);
    expect(meta('name', 'twitter:card')).toBe('summary');
    expect(meta('name', 'twitter:title')?.replace('&amp;', '&')).toBe(title);
    expect(meta('name', 'twitter:description')).toBe(description);
  });

  it('imagem social é asset existente e sem og:url inventado', () => {
    expect(meta('property', 'og:image')).toBe('/icons/icon-512.png');
    expect(meta('name', 'twitter:image')).toBe('/icons/icon-512.png');
    expect(existsSync('public/icons/icon-512.png')).toBe(true);
    // domínio canônico não registrado no repo: não inventar og:url absoluta
    expect(meta('property', 'og:url')).toBeUndefined();
  });
});
