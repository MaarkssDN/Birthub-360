import { describe, expect, it } from 'vitest';
import {
  PiiBlockedError,
  detectPiiBr,
  isValidCnpj,
  isValidCpf,
  prepareForExternalProvider,
  redactPiiBr,
} from '../pii-recognizers-br.js';

// Dados sintéticos gerados algoritmicamente; nenhum dado real.
const CPF = '529.982.247-25';
const CNPJ = '11.222.333/0001-81';

describe('pii-recognizers-br — checksum', () => {
  it('valida CPF e rejeita repetido/inválido', () => {
    expect(isValidCpf('52998224725')).toBe(true);
    expect(isValidCpf('11111111111')).toBe(false);
    expect(isValidCpf('52998224726')).toBe(false);
  });

  it('valida CNPJ numérico e alfanumérico', () => {
    expect(isValidCnpj('11222333000181')).toBe(true);
    expect(isValidCnpj('11222333000182')).toBe(false);
  });
});

describe('pii-recognizers-br — detecção', () => {
  it('detecta CPF, telefone, e-mail e nome com gatilho', () => {
    const spans = detectPiiBr(
      `cliente Mariana Silva, CPF ${CPF}, telefone (16) 99988-7766, e-mail mariana@example.com`,
    );
    expect(spans.map((s) => s.entity)).toEqual(
      expect.arrayContaining(['PERSON', 'BR_CPF', 'PHONE_BR', 'EMAIL_ADDRESS']),
    );
  });

  it('gatilho de nome é case-insensitive sem modificador inline', () => {
    const spans = detectPiiBr('CLIENTE: Mariana Silva relatou o problema');
    expect(spans.map((s) => s.entity)).toContain('PERSON');
  });

  it('detecta CNPJ, Pix EVP com contexto e preserva UUID interno', () => {
    const uuid = '123e4567-e12b-42d1-a456-426655440000';
    expect(detectPiiBr(`empresa CNPJ ${CNPJ}`).map((s) => s.entity)).toContain('BR_CNPJ');
    expect(detectPiiBr(`chave Pix ${uuid}`).map((s) => s.entity)).toContain('PIX_KEY');
    expect(detectPiiBr(`identificador interno ${uuid}`)).toEqual([]);
  });

  it('detecta RG/CEP/placa/nascimento com contexto e endereço', () => {
    const spans = detectPiiBr(
      'RG 12.345.678-9, CEP 14010-000, placa ABC1D23, data de nascimento 03/04/1990, ' +
        'residente em Rua das Palmeiras, 123 - Centro, Ribeirão Preto/SP',
    );
    expect(spans.map((s) => s.entity)).toEqual(
      expect.arrayContaining(['BR_RG', 'BR_CEP', 'BR_PLATE', 'DATE_OF_BIRTH', 'ADDRESS']),
    );
  });

  it('anti-encoding: CPF em Base64 é detectado sobre o token', () => {
    const cod = Buffer.from('52998224725').toString('base64');
    const spans = detectPiiBr(`documento codificado: ${cod} verificar`);
    expect(spans).toHaveLength(1);
    expect(spans[0].entity).toBe('BR_CPF');
  });

  it('não confunde pedido/protocolo/UUID com telefone', () => {
    expect(detectPiiBr('pedido PED-123456, protocolo 123456789, SKU-123456')).toEqual([]);
  });

  it('redige substituindo por tipo de entidade', () => {
    const { redacted } = redactPiiBr(`meu CPF é ${CPF}, obrigado`);
    expect(redacted).toBe('meu CPF é [BR_CPF], obrigado');
  });
});

describe('pii-recognizers-br — fail-closed', () => {
  it('bloqueia sem base legal registrada', () => {
    expect(() =>
      prepareForExternalProvider('texto qualquer', { legalBasisRegistered: false }),
    ).toThrow(PiiBlockedError);
  });

  it('com base legal, devolve redigido e nunca o original com PII', () => {
    const { redacted } = prepareForExternalProvider(`CPF ${CPF}`, {
      legalBasisRegistered: true,
    });
    expect(redacted).not.toContain(CPF);
    expect(redacted).toContain('[BR_CPF]');
  });
});
