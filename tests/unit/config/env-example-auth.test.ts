import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// FIX-AUTH-20: o .env.example é o contrato que o operador copia; as regras
// fail-closed de auth (FIX-AUTH-16/17, default seguro de SECURE_COOKIES,
// BETTER_AUTH_SECRET obrigatório em produção) precisam estar documentadas
// nele, senão a primeira notícia do erro é o boot abortando em produção.
// Este guarda falha se uma variável de auth consumida sumir do example ou se
// a documentação da regra que quebra o boot for removida. Ressalva de
// governança: tests/ é do Agente 08; arquivo criado por critério expresso da
// FIX-AUTH-20, para ciência/G4.

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const example = readFileSync(path.join(REPO_ROOT, '.env.example'), 'utf8');

// Variáveis de auth consumidas por src/lib/auth.ts / src/config/env.ts /
// src/config/network.ts que o operador precisa encontrar no example.
const AUTH_VARS = [
  'ALLOWED_ORIGINS',
  'BETTER_AUTH_URL',
  'BETTER_AUTH_SECRET',
  'COOKIE_DOMAIN',
  'SECURE_COOKIES',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'MICROSOFT_CLIENT_ID',
  'MICROSOFT_CLIENT_SECRET',
  'PUBLIC_BASE_URL',
  'ALLOW_DEV_AUTH_BYPASS',
] as const;

describe('.env.example — contrato de auth (FIX-AUTH-20)', () => {
  it('lista cada variável de auth consumida exatamente uma vez', () => {
    for (const name of AUTH_VARS) {
      const occurrences = example.match(new RegExp(`^${name}=`, 'gm')) ?? [];
      expect(occurrences, `${name} deveria aparecer 1x no .env.example`).toHaveLength(1);
    }
  });

  it('documenta as regras fail-closed que abortam o boot', () => {
    // FIX-AUTH-16: origens exatas, https em produção, entrada inválida falha o boot.
    expect(example).toContain('trustedOrigins');
    expect(example).toContain('Match é EXATO');
    expect(example).toContain('entrada inválida FALHA O');
    expect(example).toContain('chrome-extension://<id>');
    // FIX-AUTH-17: BETTER_AUTH_URL/PUBLIC_BASE_URL https em produção, sem exceção.
    expect(example).toContain('FIX-AUTH-17');
    expect(example).toContain('sem');
    expect(example).toContain('exceção para loopback/LAN');
    // BETTER_AUTH_SECRET obrigatório em produção com piso de 32.
    expect(example).toContain('OBRIGATÓRIO em produção');
    expect(example).toContain('mínimo 32 caracteres');
    // SECURE_COOKIES: Secure obrigatório em produção (cookie-security.ts);
    // false explícito NÃO desliga em produção (correção FIX-AUTH-21).
    expect(example).toContain('OBRIGATORIAMENTE');
    expect(example).toContain('NÃO desliga o Secure em produção');
    // OAuth social só com ID e SECRET; bypass de dev proibido em produção.
    expect(example).toContain('só é habilitado com ID **e** SECRET');
    expect(example).toContain('true com NODE_ENV=production aborta o');
  });

  it('não traz valor que pareça credencial real nas variáveis de auth', () => {
    // Segredos do example são vazios ou placeholder óbvio; um valor longo e
    // aleatório aqui seria segredo commitado disfarçado de exemplo.
    for (const name of ['BETTER_AUTH_SECRET', 'GOOGLE_CLIENT_SECRET', 'MICROSOFT_CLIENT_SECRET']) {
      const value = example.match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1]?.trim() ?? '';
      const looksLikePlaceholder =
        value === '' || /replace|change|example|placeholder|your[-_]/i.test(value);
      expect(looksLikePlaceholder, `${name} no .env.example deve ser vazio/placeholder`).toBe(
        true,
      );
    }
  });
});
