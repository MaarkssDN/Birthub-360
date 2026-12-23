import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// A credencial do portal (webhookUrl) não é carregada antes de autenticar o webhook de
// entrada: o lookup pré-auth seleciona só os campos de autenticação.
describe('webhook Bitrix — credencial só após autenticar', () => {
  const source = readFileSync('src/features/integrations/bitrix/bitrix.webhook.ts', 'utf8');

  it('lookup pré-auth usa select mínimo sem webhookUrl', () => {
    const preAuth = source.slice(
      source.indexOf('bypassRls: true'),
      source.indexOf('safeEqual(applicationToken'),
    );
    expect(preAuth).toContain('webhookSecret: true');
    expect(preAuth).not.toContain('webhookUrl');
  });

  it('client.ts não loga erro bruto que possa carregar a webhookUrl com token', () => {
    const client = readFileSync('src/features/integrations/bitrix/service/client.ts', 'utf8');
    expect(client).not.toMatch(/logger\.(warn|error)\(\{ err: error \}/);
  });

  it('webhookUrl é carregada escopada por tenant depois da autenticação', () => {
    expect(source).toContain(
      'where: { id: connection.id, organizationId: connection.organizationId }',
    );
  });
});
