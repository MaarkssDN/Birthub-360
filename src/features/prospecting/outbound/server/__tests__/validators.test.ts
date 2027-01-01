import { describe, expect, it } from 'vitest';
import { isUrlSafeForOutboundWebhook } from '../validators.js';

/**
 * FIX-PROSPECCAO-18 (Squad H40) — só Base A sintética: o gate anti-SSRF do
 * webhook outbound só bloqueava IPv6 link-local com prefixo literal "fe80:"
 * e não enxergava IPv4-mapeado. O parser de URL normaliza
 * [::ffff:127.0.0.1] para ::ffff:7f00:1 e [fe90::1]/[febf::1] são fe80::/10
 * legítimo — os três passavam como "seguros" apontando para dentro da rede.
 */
describe('isUrlSafeForOutboundWebhook — IPv6 link-local e IPv4-mapeado', () => {
  it.each([
    'https://[::ffff:127.0.0.1]/webhook',
    'https://[::ffff:10.0.0.5]/webhook',
    'https://[::ffff:192.168.1.1]/webhook',
    'https://[::ffff:169.254.169.254]/webhook',
    'https://[fe80::1]/webhook',
    'https://[fe90::1]/webhook',
    'https://[febf::1]/webhook',
    'https://[fd00::1]/webhook',
    'https://[::1]/webhook',
  ])('bloqueia destino interno %s', (url) => {
    expect(isUrlSafeForOutboundWebhook(url).safe).toBe(false);
  });

  it.each([
    'https://[::ffff:8.8.8.8]/webhook',
    'https://[2606:4700:4700::1111]/webhook',
    'https://empresa.bitrix24.com/rest/1/token-sintetico/',
    'https://8.8.8.8/webhook',
  ])('mantém destino público %s', (url) => {
    expect(isUrlSafeForOutboundWebhook(url).safe).toBe(true);
  });
});
