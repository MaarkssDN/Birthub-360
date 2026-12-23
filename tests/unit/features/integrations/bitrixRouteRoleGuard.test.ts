import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Matriz de papel das leituras Bitrix: quem usa credencial/configuração do portal exige
// importRoles (ADMIN/GESTOR/CLOSER/SDR) ou managementRoles; VISUALIZADOR fica fora.
// Guard de fonte sobre bitrix.routes.ts — regressão barata contra rota nova sem trava.
describe('rotas Bitrix — trava de papel nas leituras do portal', () => {
  const routes = readFileSync('src/features/integrations/bitrix/bitrix.routes.ts', 'utf8');

  it.each([
    '/deal-pipelines',
    '/deal-stages',
    '/lead-statuses',
    '/users',
    '/fields',
    '/sync-rules',
    '/sync-logs',
  ])('GET %s exige importRoles', (route) => {
    const pattern = new RegExp(
      `router\\.get\\(\\s*'${route.replace('/', '\\/')}',\\s*(importRoles|managementRoles),`,
    );
    expect(routes).toMatch(pattern);
  });
});
