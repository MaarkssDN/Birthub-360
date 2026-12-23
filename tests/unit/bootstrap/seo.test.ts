// @vitest-environment node
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  buildRobotsTxt,
  buildSitemapXml,
  mountSeoRoutes,
  resolvePublicOrigin,
} from '../../../src/bootstrap/seo.js';

describe('resolvePublicOrigin', () => {
  it('prioriza PUBLIC_BASE_URL configurada, sem inventar domínio', () => {
    expect(
      resolvePublicOrigin({
        configuredBaseUrl: 'https://exemplo.com.br/app',
        protocol: 'http',
        host: 'localhost:3024',
      }),
    ).toBe('https://exemplo.com.br');
  });

  it('sem configuração, deriva a origem do protocolo e Host da requisição', () => {
    expect(resolvePublicOrigin({ protocol: 'https', host: 'app.exemplo.com' })).toBe(
      'https://app.exemplo.com',
    );
  });

  it('rejeita Host ausente, protocolo inválido e Host com credencial/caminho', () => {
    expect(resolvePublicOrigin({ protocol: 'https' })).toBeNull();
    expect(resolvePublicOrigin({ protocol: 'ftp', host: 'app.exemplo.com' })).toBeNull();
    expect(resolvePublicOrigin({ protocol: 'https', host: 'user@app.exemplo.com' })).toBeNull();
    expect(resolvePublicOrigin({ protocol: 'https', host: 'app.exemplo.com/admin' })).toBeNull();
  });
});

describe('robots.txt e sitemap.xml', () => {
  it('robots bloqueia superfícies privadas e aponta o sitemap absoluto', () => {
    const robots = buildRobotsTxt('https://app.exemplo.com');
    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Disallow: /app/');
    expect(robots).toContain('Disallow: /login');
    expect(robots).toContain('Disallow: /book/');
    expect(robots).toContain('Sitemap: https://app.exemplo.com/sitemap.xml');
  });

  it('sitemap lista só rotas públicas canônicas com URLs absolutas', () => {
    const sitemap = buildSitemapXml('https://app.exemplo.com');
    expect(sitemap).toContain('<loc>https://app.exemplo.com/</loc>');
    expect(sitemap).toContain('<loc>https://app.exemplo.com/privacy</loc>');
    expect(sitemap).toContain('<loc>https://app.exemplo.com/terms</loc>');
    expect(sitemap).not.toContain('exemplo.com/app');
    expect(sitemap).not.toContain('/login');
    expect(sitemap).not.toContain('/welcome');
  });

  it('rotas respondem texto/XML, não o shell da SPA', async () => {
    const app = express();
    mountSeoRoutes(app, (_req, _res, next) => next());

    const robots = await request(app).get('/robots.txt').set('Host', 'app.exemplo.com');
    expect(robots.status).toBe(200);
    expect(robots.headers['content-type']).toContain('text/plain');
    expect(robots.text).toContain('Disallow: /app/');

    const sitemap = await request(app).get('/sitemap.xml').set('Host', 'app.exemplo.com');
    expect(sitemap.status).toBe(200);
    expect(sitemap.headers['content-type']).toContain('application/xml');
    expect(sitemap.text).toContain('<loc>http://app.exemplo.com/privacy</loc>');
  });
});
