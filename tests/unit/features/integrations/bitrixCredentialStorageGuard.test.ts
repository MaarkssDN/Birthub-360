import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Credencial Bitrix24 nunca persiste no cliente: nem localStorage/sessionStorage, e o
// segredo revelado tem expurgo temporizado. Guard de fonte (regressão barata e direta).
describe('credencial Bitrix no cliente — sem storage, segredo com expurgo', () => {
  const hook = readFileSync('src/hooks/useBitrixIntegration.ts', 'utf8');
  const integrations = readFileSync(
    'src/features/integrations/components/Integrations.tsx',
    'utf8',
  );

  it('hook e tela de integrações não usam localStorage/sessionStorage', () => {
    expect(hook).not.toMatch(/localStorage|sessionStorage/);
    expect(integrations).not.toMatch(/localStorage|sessionStorage/);
  });

  it('segredo revelado expira em 60s e limpa ao copiar', () => {
    expect(integrations).toContain('setTimeout(() => setRevealedWebhookSecret(null), 60_000)');
    expect(integrations).toContain('await navigator.clipboard.writeText(revealedWebhookSecret)');
  });
});
