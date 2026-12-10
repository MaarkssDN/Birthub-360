// @vitest-environment node
/**
 * ONDA-029 / T03 (V-01) — sanitizeAuditPayload: máscara de PII e redação de
 * chaves sensíveis no payload de AuditLog.details antes do JSON.stringify.
 */
import { describe, expect, it } from 'vitest';
import { fakeCpf } from '../../../helpers/fakeCpf.js';
import { sanitizeAuditPayload } from '../../../../src/lib/security/auditSanitizer.js';

const FAKE_CPF = fakeCpf(); // FAKE: CPF sintético

describe('sanitizeAuditPayload', () => {
  it('mascara PII em strings preservando a estrutura JSON', () => {
    const out = sanitizeAuditPayload({
      device: 'iphone',
      afterState: {
        name: 'Ana',
        email: 'ana@empresa.com',
        cpf: '123.456.789-09',
        phone: '(11) 98765-4321',
        cnpj: '12.345.678/0001-90',
      },
    }) as any;

    expect(out.afterState.name).toBe('Ana');
    expect(out.afterState.email).toBe('[EMAIL_OCULTO]');
    expect(out.afterState.cpf).toBe('[CPF_OCULTO]');
    // PHONE_REGEX não consome o '(' inicial de '(11) ...' — o dígito é mascarado,
    // o parêntese residual não é PII. Assert por contenção, não igualdade.
    expect(out.afterState.phone).toContain('[TELEFONE_OCULTO]');
    expect(out.afterState.cnpj).toBe('[CNPJ_OCULTO]');
    expect(() => JSON.stringify(out)).not.toThrow();
  });

  it('redacta valores de chaves sensíveis em qualquer profundidade', () => {
    const out = sanitizeAuditPayload({
      afterState: {
        status: 'ok',
        password: 's3nha',
        config: { apiKey: 'k-123', deep: { authorization: 'Bearer x', token: 't' } },
      },
    }) as any;

    expect(out.afterState.status).toBe('ok');
    expect(out.afterState.password).toBe('[REDACTED]');
    expect(out.afterState.config.apiKey).toBe('[REDACTED]');
    expect(out.afterState.config.deep.authorization).toBe('[REDACTED]');
    expect(out.afterState.config.deep.token).toBe('[REDACTED]');
    const serialized = JSON.stringify(out);
    expect(serialized).not.toContain('s3nha');
    expect(serialized).not.toContain('k-123');
    expect(serialized).not.toContain('Bearer x');
  });

  it('preserva tipos primitivos, arrays e Date', () => {
    const when = new Date('2026-01-01T00:00:00.000Z');
    const out = sanitizeAuditPayload({
      count: 3,
      active: true,
      tags: ['a', 'b'],
      at: when,
      nothing: null,
    }) as any;

    expect(out.count).toBe(3);
    expect(out.active).toBe(true);
    expect(out.tags).toEqual(['a', 'b']);
    expect(out.at).toBe(when.toISOString());
    expect(out.nothing).toBeNull();
  });

  it('mascara PII em campos enumeráveis de instâncias de classe (gap do parecer 09)', () => {
    class ContactLike {
      name = 'Bruno';
      email = 'bruno.pessoa@example.com';
      cpf = FAKE_CPF;
    }
    const out = sanitizeAuditPayload({ afterState: new ContactLike() }) as any;
    const serialized = JSON.stringify(out);
    expect(serialized).not.toContain('bruno.pessoa@example.com');
    expect(serialized).not.toContain(FAKE_CPF);
    expect(out.afterState.email).toBe('[EMAIL_OCULTO]');
    expect(out.afterState.cpf).toBe('[CPF_OCULTO]');
    expect(out.afterState.name).toBe('Bruno');
  });

  it('instância de classe não serializável vira placeholder, nunca vaza', () => {
    class Bad {
      email = 'x@y.com';
      toJSON() {
        throw new Error('boom');
      }
    }
    const out = sanitizeAuditPayload({ afterState: new Bad() }) as any;
    expect(out.afterState).toBe('[OBJETO_NAO_SERIALIZAVEL]');
    expect(() => JSON.stringify(out)).not.toThrow();
  });

  it('corta ciclos e profundidade excessiva sem lançar', () => {
    const cyclic: Record<string, unknown> = { email: 'a@b.com' };
    cyclic.self = cyclic;
    const out = sanitizeAuditPayload(cyclic);
    expect(() => JSON.stringify(out)).not.toThrow();

    let deep: Record<string, unknown> = { v: 1 };
    for (let i = 0; i < 10; i++) deep = { next: deep };
    expect(() => JSON.stringify(sanitizeAuditPayload(deep))).not.toThrow();
  });
});
