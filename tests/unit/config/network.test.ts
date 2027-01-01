import { describe, expect, it } from 'vitest';
import {
  isOriginAllowed,
  parseAllowedOrigins,
  productionHttpsUrlViolation,
  trustedOriginFromUrl,
  validateOrigin,
} from '../../../src/config/network';

describe('network configuration', () => {
  it('normalizes and deduplicates configured origins', () => {
    expect(
      parseAllowedOrigins(
        'http://localhost:3000/, http://192.168.60.217:3000, http://localhost:3000',
      ),
    ).toEqual(['http://localhost:3000', 'http://192.168.60.217:3000']);
  });

  it('allows non-browser requests and exact configured origins', () => {
    const allowed = ['http://192.168.60.217:3000'];
    expect(isOriginAllowed(undefined, allowed)).toBe(true);
    expect(isOriginAllowed('http://192.168.60.217:3000/', allowed)).toBe(true);
  });

  it('rejects origins outside the allowlist', () => {
    expect(isOriginAllowed('https://untrusted.example', ['http://localhost:3000'])).toBe(false);
  });
});

// FIX-AUTH-16: validação fail-closed das origens confiáveis.
describe('validateOrigin / parseAllowedOrigins (FIX-AUTH-16)', () => {
  it('aceita https com e sem porta em produção, normalizando host e porta default', () => {
    expect(
      parseAllowedOrigins('https://app.birthhub360.com.br, https://APP.example.com:443/', {
        production: true,
      }),
    ).toEqual(['https://app.birthhub360.com.br', 'https://app.example.com']);
    expect(parseAllowedOrigins('https://app.example.com:8443', { production: true })).toEqual([
      'https://app.example.com:8443',
    ]);
  });

  it('aceita a origem exata da extensão Chrome em produção (documentada no .env.example)', () => {
    expect(
      parseAllowedOrigins('https://app.example.com,chrome-extension://abcdefghijklmnop', {
        production: true,
      }),
    ).toEqual(['https://app.example.com', 'chrome-extension://abcdefghijklmnop']);
  });

  it('fora de produção aceita http só em loopback/LAN e capacitor://localhost', () => {
    expect(
      parseAllowedOrigins(
        'http://localhost:3024,http://127.0.0.1:5173,http://192.168.0.50:5173,capacitor://localhost',
        { production: false },
      ),
    ).toEqual([
      'http://localhost:3024',
      'http://127.0.0.1:5173',
      'http://192.168.0.50:5173',
      'capacitor://localhost',
    ]);
  });

  it.each([
    ['*', 'wildcard'],
    ['https://*.example.com', 'wildcard'],
    ['https://app.example.com/caminho', 'path'],
    ['https://app.example.com/?x=1', 'query'],
    ['https://app.example.com/#frag', 'fragment'],
    ['https://usuario:senha@app.example.com', 'credencial'],
    ['ftp://app.example.com', 'scheme'],
    ['app.example.com', 'URL válida'],
    ['null', 'URL válida'],
    ['https://app.example.com\\@evil.example', 'barra invertida'],
    ['chrome-extension://abc:1234', 'porta'],
    ['capacitor://evil.example', 'capacitor'],
  ])('rejeita %s em produção', (entry, reasonPart) => {
    const result = validateOrigin(entry, { production: true });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain(reasonPart);
    expect(() => parseAllowedOrigins(entry, { production: true })).toThrow(/ALLOWED_ORIGINS/);
  });

  it('rejeita http público em produção e também fora dela', () => {
    expect(validateOrigin('http://app.example.com', { production: true }).ok).toBe(false);
    expect(validateOrigin('http://app.example.com', { production: false }).ok).toBe(false);
    expect(validateOrigin('http://localhost:3000', { production: true }).ok).toBe(false);
  });

  it('erro de parse não ecoa credencial embutida da entrada inválida', () => {
    let message = '';
    try {
      parseAllowedOrigins('https://app.example.com,https://usuario:segredo123@evil.example', {
        production: true,
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('entrada 2');
    expect(message).not.toContain('segredo123');
    expect(message).not.toContain('usuario');
  });

  it('lista vazia/ausente continua vazia (fallback é dos consumidores)', () => {
    expect(parseAllowedOrigins(undefined, { production: true })).toEqual([]);
    expect(parseAllowedOrigins(' , ', { production: true })).toEqual([]);
  });
});

describe('trustedOriginFromUrl (FIX-AUTH-16)', () => {
  it('extrai só a origem, descartando path de prefixo e barra final', () => {
    expect(trustedOriginFromUrl('https://app.example.com/api/auth')).toBe(
      'https://app.example.com',
    );
    expect(trustedOriginFromUrl('http://localhost:3024/')).toBe('http://localhost:3024');
  });

  it.each([
    'https://usuario:senha@app.example.com',
    'https://app.example.com/?x=1',
    'https://*.example.com',
    'chrome-extension://abcdefghijklmnop',
    'não-é-url',
  ])('rejeita BETTER_AUTH_URL inválida: %s', (value) => {
    expect(() => trustedOriginFromUrl(value)).toThrow(/BETTER_AUTH_URL/);
  });

  it('erro não ecoa credencial embutida', () => {
    let message = '';
    try {
      trustedOriginFromUrl('https://usuario:segredo123@app.example.com');
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).not.toContain('segredo123');
  });

  // FIX-AUTH-17: http em produção rejeitado também na origem confiável.
  it('rejeita http em produção, inclusive loopback/LAN, e aceita fora dela', () => {
    expect(() =>
      trustedOriginFromUrl('http://app.example.com', { production: true }),
    ).toThrow(/BETTER_AUTH_URL.*https/);
    expect(() =>
      trustedOriginFromUrl('http://localhost:3024', { production: true }),
    ).toThrow(/https/);
    expect(() =>
      trustedOriginFromUrl('http://192.168.0.50:3000', { production: true }),
    ).toThrow(/https/);
    expect(trustedOriginFromUrl('http://localhost:3024', { production: false })).toBe(
      'http://localhost:3024',
    );
    expect(trustedOriginFromUrl('https://app.example.com', { production: true })).toBe(
      'https://app.example.com',
    );
  });
});

// FIX-AUTH-17: BETTER_AUTH_URL/PUBLIC_BASE_URL https obrigatórias em produção.
describe('productionHttpsUrlViolation (FIX-AUTH-17)', () => {
  it.each(['BETTER_AUTH_URL', 'PUBLIC_BASE_URL'] as const)(
    'rejeita http em %s em produção nomeando a variável, sem ecoar o valor',
    (name) => {
      const violation = productionHttpsUrlViolation(name, 'http://app.example.com', {
        production: true,
      });
      expect(violation).toContain(name);
      expect(violation).toContain('https://');
      expect(violation).not.toContain('app.example.com');
    },
  );

  it('sem exceção loopback/LAN em produção', () => {
    expect(
      productionHttpsUrlViolation('BETTER_AUTH_URL', 'http://localhost:3024', {
        production: true,
      }),
    ).not.toBeNull();
    expect(
      productionHttpsUrlViolation('PUBLIC_BASE_URL', 'http://192.168.0.50:3000', {
        production: true,
      }),
    ).not.toBeNull();
  });

  it('aceita https em produção, com path de prefixo, e ausência/vazio', () => {
    expect(
      productionHttpsUrlViolation('BETTER_AUTH_URL', 'https://app.example.com', {
        production: true,
      }),
    ).toBeNull();
    expect(
      productionHttpsUrlViolation('PUBLIC_BASE_URL', 'https://app.example.com/prefixo', {
        production: true,
      }),
    ).toBeNull();
    expect(
      productionHttpsUrlViolation('BETTER_AUTH_URL', undefined, { production: true }),
    ).toBeNull();
    expect(
      productionHttpsUrlViolation('PUBLIC_BASE_URL', '  ', { production: true }),
    ).toBeNull();
  });

  it('fora de produção não rejeita http de dev (.env.example)', () => {
    expect(
      productionHttpsUrlViolation('BETTER_AUTH_URL', 'http://localhost:3024', {
        production: false,
      }),
    ).toBeNull();
    expect(
      productionHttpsUrlViolation('PUBLIC_BASE_URL', 'http://localhost:3000', {
        production: false,
      }),
    ).toBeNull();
  });

  it('rejeita formato inválido/credencial em produção sem ecoar o valor', () => {
    const violation = productionHttpsUrlViolation(
      'PUBLIC_BASE_URL',
      'https://usuario:segredo123@app.example.com',
      { production: true },
    );
    expect(violation).toContain('PUBLIC_BASE_URL');
    expect(violation).not.toContain('segredo123');
    expect(
      productionHttpsUrlViolation('BETTER_AUTH_URL', 'não-é-url', { production: true }),
    ).toContain('BETTER_AUTH_URL');
  });
});
