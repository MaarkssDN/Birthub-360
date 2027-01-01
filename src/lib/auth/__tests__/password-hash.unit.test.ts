import { argon2idAsync } from '@noble/hashes/argon2.js';
import { hashPassword as hashBetterAuthScryptPassword } from 'better-auth/crypto';
import { describe, expect, it } from 'vitest';
import { hashPasswordArgon2id, isArgon2idHash, verifyPasswordHash } from '../password-hash.js';

// Testes do Agente 96 (Nera) — Onda 3, auditoria B-03/B-04 sobre src/lib/auth/**.
// Cobre os limites de parâmetros Argon2 na verificação (hash persistido adulterado não pode
// pedir memória ilimitada nem derrubar o login com exceção) e o roundtrip Argon2id/scrypt.

describe('password-hash (Argon2id + fallback scrypt legado)', () => {
  // Argon2id m=19456,t=2 é intencionalmente caro (é o ponto do KDF) — em hosts compartilhados
  // cada operação pode levar vários segundos; timeout explícito evita flake no gate.
  it('faz roundtrip: hash gerado verifica a senha correta e rejeita a errada', {
    timeout: 60_000,
  }, async () => {
    const hash = await hashPasswordArgon2id('Senha-Forte-123!');
    expect(isArgon2idHash(hash)).toBe(true);
    expect(hash.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);

    await expect(verifyPasswordHash({ hash, password: 'Senha-Forte-123!' })).resolves.toBe(true);
    await expect(verifyPasswordHash({ hash, password: 'senha-errada' })).resolves.toBe(false);
  });

  it('hashes distintos para a mesma senha (salt aleatório)', { timeout: 60_000 }, async () => {
    const a = await hashPasswordArgon2id('mesma-senha');
    const b = await hashPasswordArgon2id('mesma-senha');
    expect(a).not.toBe(b);
    await expect(verifyPasswordHash({ hash: a, password: 'mesma-senha' })).resolves.toBe(true);
    await expect(verifyPasswordHash({ hash: b, password: 'mesma-senha' })).resolves.toBe(true);
  });

  it('rejeita entradas inválidas sem lançar exceção', async () => {
    await expect(verifyPasswordHash({ hash: '', password: 'x' })).resolves.toBe(false);
    await expect(verifyPasswordHash({ hash: 'nao-e-um-hash', password: 'x' })).resolves.toBe(false);
    await expect(
      verifyPasswordHash({ hash: '$argon2id$v=19$m=19456,t=2,p=1$@@@', password: 'x' }),
    ).resolves.toBe(false);
  });

  // Regressão Onda 3: parâmetros vindos do hash persistido eram ilimitados — um hash adulterado
  // com m astronômico podia alocar memória sem teto (DoS) e parâmetros inválidos faziam o
  // argon2idAsync lançar exceção que propagava para o login (500) em vez de negar a senha.
  it('rejeita hash Argon2 com parâmetros fora dos limites sem computar nem lançar', async () => {
    const salt = Buffer.from('0123456789abcdef').toString('base64'); // 16 bytes
    const fakeHash = Buffer.alloc(32).toString('base64');

    const absurdMemory = `$argon2id$v=19$m=999999999,t=2,p=1$${salt}$${fakeHash}`;
    const absurdTime = `$argon2id$v=19$m=19456,t=999999,p=1$${salt}$${fakeHash}`;
    const absurdParallel = `$argon2id$v=19$m=19456,t=2,p=999$${salt}$${fakeHash}`;
    const badVersion = `$argon2id$v=99$m=19456,t=2,p=1$${salt}$${fakeHash}`;
    const lowVersion = `$argon2id$v=1$m=19456,t=2,p=1$${salt}$${fakeHash}`;
    const hugeSalt = `$argon2id$v=19$m=19456,t=2,p=1$${Buffer.alloc(4096).toString('base64')}$${fakeHash}`;

    for (const hash of [
      absurdMemory,
      absurdTime,
      absurdParallel,
      badVersion,
      lowVersion,
      hugeSalt,
    ]) {
      await expect(
        verifyPasswordHash({ hash, password: 'qualquer' }),
        `hash deveria ser rejeitado: ${hash.slice(0, 60)}`,
      ).resolves.toBe(false);
    }
  });

  it('hash Argon2 estruturalmente válido mas com hash incorreto retorna false (não lança)', {
    timeout: 60_000,
  }, async () => {
    const real = await hashPasswordArgon2id('senha-real');
    const parts = real.split('$');
    // Mantém parâmetros/salt válidos, troca só o hash final por bytes aleatórios do mesmo tamanho.
    const tamperedHash = Buffer.alloc(32, 0xab).toString('base64').replace(/=+$/, '');
    const tampered = `${parts.slice(0, 5).join('$')}$${tamperedHash}`;
    await expect(verifyPasswordHash({ hash: tampered, password: 'senha-real' })).resolves.toBe(
      false,
    );
  });

  // FIX-AUTH-61: o decoder base64 do Node ignora caractere fora do alfabeto,
  // aceita padding e descarta bits excedentes — sem estritez, o mesmo
  // verificador tinha infinitas codificações aceitas (maleabilidade da
  // identidade da credencial e divergência de parsers PHC). Só a forma
  // canônica emitida por hashPasswordArgon2id verifica.
  it('rejeita codificação PHC não-canônica do mesmo verificador', { timeout: 60_000 }, async () => {
    const real = await hashPasswordArgon2id('senha-real');
    const parts = real.split('$');
    const salt = parts[4] ?? '';
    const hashSegment = parts[5] ?? '';
    const rebuild = (version: string, params: string, s: string, h: string) =>
      `$argon2id$${version}$${params}$${s}$${h}`;

    const malleable = [
      rebuild('v=19', 'm=19456,t=2,p=1', `${salt}==`, hashSegment),
      rebuild('v=19', 'm=19456,t=2,p=1', ` ${salt} `, hashSegment),
      rebuild('v=19', 'm=19456,t=2,p=1', `${salt.slice(0, 4)}!${salt.slice(4)}`, hashSegment),
      rebuild('v=19', 'm=19456,t=2,p=1', salt, `${hashSegment}=`),
      rebuild('v=019', 'm=19456,t=2,p=1', salt, hashSegment),
      rebuild('v=19', 'm=019456,t=2,p=1', salt, hashSegment),
    ];
    for (const hash of malleable) {
      await expect(
        verifyPasswordHash({ hash, password: 'senha-real' }),
        `codificação não-canônica deveria ser rejeitada: ${hash}`,
      ).resolves.toBe(false);
    }
    // A forma canônica continua verificando.
    await expect(verifyPasswordHash({ hash: real, password: 'senha-real' })).resolves.toBe(true);
  });

  // FIX-AUTH-64: o verify do Better Auth usa só os dois primeiros segmentos
  // do split(':') — segmento extra no hash legado verificava igual, e salt
  // arbitrário ia direto para o scrypt. Só a forma canônica emitida
  // (salt 16 B + chave 64 B, hex minúsculo) verifica no fallback.
  it('rejeita hash scrypt legado fora da forma canônica', { timeout: 60_000 }, async () => {
    const legacy = await hashBetterAuthScryptPassword('Senha-Legada-123!');
    const [salt = '', key = ''] = legacy.split(':');

    const malleable = [
      `${legacy}:extra`,
      `${legacy}:`,
      `${salt.toUpperCase()}:${key}`,
      `${salt}:${key.toUpperCase()}`,
      `${salt}:${key.slice(0, -2)}`,
      `${'a'.repeat(4096)}:${key}`,
    ];
    for (const hash of malleable) {
      await expect(
        verifyPasswordHash({ hash, password: 'Senha-Legada-123!' }),
        `legado não-canônico deveria ser rejeitado: ${hash.slice(0, 60)}`,
      ).resolves.toBe(false);
    }
    // A forma canônica continua verificando (e migra no login, FIX-AUTH-63).
    await expect(verifyPasswordHash({ hash: legacy, password: 'Senha-Legada-123!' })).resolves.toBe(
      true,
    );
  });

  // FIX-AUTH-80: senha vazia nao e credencial. Chamadores diretos de
  // hashPasswordArgon2id (team/voice-hub) nao passam pela politica do
  // Better Auth (min 8): '' gerava verificador valido e '' verificava
  // true contra ele. E verifyPasswordHash(null) lancava no destructure
  // em vez de negar. Vazia/malformado nega sem lancar; senha real intacta.
  it('senha vazia nao gera nem verifica credencial e dado malformado nega sem lancar', {
    timeout: 60_000,
  }, async () => {
    await expect(hashPasswordArgon2id('')).rejects.toThrow();
    await expect(hashPasswordArgon2id(null as never)).rejects.toThrow();
    await expect(hashPasswordArgon2id(42 as never)).rejects.toThrow();

    // Verificador Argon2id canonico da senha vazia (como um registro
    // legado/adulterado persistido): '' nao pode verificar contra ele.
    const salt = new Uint8Array(Buffer.from('0123456789abcdef'));
    const derived = await argon2idAsync('', salt, { m: 19456, t: 2, p: 1, dkLen: 32, version: 19 });
    const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64').replace(/=+$/, '');
    const emptyHash = `$argon2id$v=19$m=19456,t=2,p=1$${b64(salt)}$${b64(derived)}`;
    await expect(verifyPasswordHash({ hash: emptyHash, password: '' })).resolves.toBe(false);

    await expect(verifyPasswordHash(null as never)).resolves.toBe(false);
    await expect(verifyPasswordHash(undefined as never)).resolves.toBe(false);
    await expect(verifyPasswordHash('x' as never)).resolves.toBe(false);
    await expect(verifyPasswordHash({} as never)).resolves.toBe(false);
  });
});
