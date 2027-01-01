import { describe, expect, it, vi } from 'vitest';
import {
  extractDomainFromWebsite,
  guessDomainAndEmails,
  guessWhatsappFromPhone,
} from '../domainGuess.js';

vi.mock('../../email-verification.service.js', () => ({
  checkEmailDeliverability: vi.fn(),
}));

describe('domainGuess — limites (FIX-PROSPECCAO-14)', () => {
  it('não extrai localhost/IP como domínio de empresa', () => {
    expect(extractDomainFromWebsite('http://localhost:3000')).toBeNull();
    expect(extractDomainFromWebsite('https://192.168.0.1/site')).toBeNull();
    expect(extractDomainFromWebsite('www.empresa.com.br')).toBe('empresa.com.br');
  });

  it('WhatsApp só com DDD válido e celular', () => {
    expect(guessWhatsappFromPhone('00987654321')).toBeNull();
    expect(guessWhatsappFromPhone('+55 11 98765-4321')).toBe('+55 11 98765-4321');
    expect(guessWhatsappFromPhone('1132654321')).toBeNull();
  });

  it('slug não corta sufixo dentro do nome (Acme continua acme)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 404 })),
    );
    const result = await guessDomainAndEmails('Acme Transportes LTDA');
    expect(result.domain).toBe('acmetransportes.com.br');
    vi.unstubAllGlobals();
  });
});
