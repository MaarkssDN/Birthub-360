import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../..');
const indexHtml = readFileSync(path.join(root, 'index.html'), 'utf8');
const viteConfig = readFileSync(path.join(root, 'vite.config.ts'), 'utf8');

/** Dimensões reais do PNG (IHDR: largura/altura big-endian nos bytes 16–23). */
function pngSize(rel: string): string {
  const buf = readFileSync(path.join(root, rel));
  expect(buf.subarray(1, 4).toString('ascii')).toBe('PNG');
  return `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
}

describe('favicon/manifest (id4229)', () => {
  it('index.html declara sizes reais: SVG any, fallback PNG 64, apple 180', () => {
    expect(indexHtml).toContain(
      '<link rel="icon" type="image/svg+xml" sizes="any" href="/brand/birthhub360-icone.svg" />',
    );
    // favicon.ico é PNG 64x64 (extensão histórica): type/sizes dizem a verdade.
    expect(pngSize('public/favicon.ico')).toBe('64x64');
    expect(indexHtml).toContain(
      '<link rel="icon" type="image/png" sizes="64x64" href="/favicon.ico" />',
    );
    expect(pngSize('public/apple-touch-icon.png')).toBe('180x180');
    expect(indexHtml).toContain(
      '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />',
    );
  });

  it('manifest tem id estável, lang/dir e categories', () => {
    expect(viteConfig).toContain("id: '/app'");
    expect(viteConfig).toContain("lang: 'pt-BR'");
    expect(viteConfig).toContain("dir: 'ltr'");
    expect(viteConfig).toContain("categories: ['business', 'productivity']");
  });

  it('ícones do manifest com purpose explícito e sizes conferindo o arquivo', () => {
    expect(pngSize('public/icons/icon-192.png')).toBe('192x192');
    expect(pngSize('public/icons/icon-512.png')).toBe('512x512');
    expect(pngSize('public/icons/icon-512-maskable.png')).toBe('512x512');
    expect(viteConfig).toContain("purpose: 'any'");
    expect(viteConfig).toContain("purpose: 'maskable'");
  });

  it('shortcuts com description e ícone tipado', () => {
    expect(viteConfig).toContain("description: 'Abrir o CRM'");
    expect(viteConfig).toContain("description: 'Abrir a prospecção'");
    expect(viteConfig).not.toMatch(/icons: \[\{ src: '\/icons\/icon-192\.png', sizes: '192x192' \}\]/);
  });
});
