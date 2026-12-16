import { describe, expect, it } from 'vitest';
import {
  PiiBlockedError,
  detectPiiBr,
  isValidCnpj,
  isValidCpf,
  PII_REVIEW_THRESHOLD,
  prepareForExternalProvider,
  redactPiiBr,
  resolveOverlaps,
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

describe('pii-recognizers-br — cobertura de ramos', () => {
  it('checksum: formatos inválidos e CNPJ alfanumérico válido', () => {
    expect(isValidCpf('123')).toBe(false);
    expect(isValidCnpj('123')).toBe(false);
    expect(isValidCnpj('AB123456780107')).toBe(true);
    expect(isValidCnpj('AB123456780108')).toBe(false);
  });

  it('checksum inválido só detecta com contexto', () => {
    expect(detectPiiBr('documento 529.982.247-26').map((s) => s.entity)).toContain('BR_CPF');
    expect(detectPiiBr('numero 529.982.247-26 solto')).toEqual([]);
    expect(detectPiiBr('empresa 11.222.333/0001-82').map((s) => s.entity)).toContain('BR_CNPJ');
    expect(detectPiiBr('codigo 11.222.333/0001-82 solto')).toEqual([]);
  });

  it('cartão: Luhn válido, inválido com contexto e inválido sem contexto', () => {
    expect(detectPiiBr('cartao 4111 1111 1111 1111').map((s) => s.entity)).toContain('CREDIT_CARD');
    expect(detectPiiBr('fatura 4111 1111 1111 1112').map((s) => s.entity)).toContain('CREDIT_CARD');
    expect(detectPiiBr('sequencia 4111 1111 1111 1112 solta')).toEqual([]);
  });

  it('telefone: fixo, +55, sem formatação e relabel Pix', () => {
    expect(detectPiiBr('ligar (16) 3232-1010').map((s) => s.entity)).toContain('PHONE_BR');
    expect(detectPiiBr('whatsapp +55 16 99988-7766').map((s) => s.entity)).toContain('PHONE_BR');
    expect(detectPiiBr('celular 16999887766').map((s) => s.entity)).toContain('PHONE_BR');
    expect(detectPiiBr('chave pix (16) 99988-7766').map((s) => s.entity)).toContain('PIX_KEY');
  });

  it('RG e nascimento sem contexto não detectam; CEP/placa sem contexto são review', () => {
    expect(detectPiiBr('codigo 12.345.678-9 solto')).toEqual([]);
    expect(detectPiiBr('entrega em 03/04/1990')).toEqual([]);
    // Sem contexto: fora do limiar de ação, dentro da banda de revisão.
    expect(detectPiiBr('codigo 14010-000')).toEqual([]);
    expect(detectPiiBr('codigo ABC1D23')).toEqual([]);
    expect(detectPiiBr('codigo 14010-000', PII_REVIEW_THRESHOLD).map((s) => s.entity)).toContain(
      'BR_CEP',
    );
    expect(detectPiiBr('codigo ABC1D23', PII_REVIEW_THRESHOLD).map((s) => s.entity)).toContain(
      'BR_PLATE',
    );
    // Com contexto: ação automática.
    expect(detectPiiBr('CEP 14010-000').map((s) => s.entity)).toContain('BR_CEP');
    expect(detectPiiBr('placa ABC1D23').map((s) => s.entity)).toContain('BR_PLATE');
  });

  it('nome: aqui é, linha isolada, gatilho nome completo e parada em verbo', () => {
    expect(detectPiiBr('aqui é mariana silva, tudo bem').map((s) => s.entity)).toContain('PERSON');
    expect(detectPiiBr('Mariana Silva\nassinatura').map((s) => s.entity)).toContain('PERSON');
    expect(detectPiiBr('nome completo? cliente Mariana Silva').map((s) => s.entity)).toContain(
      'PERSON',
    );
    const spans = detectPiiBr('cliente Mariana Silva relatou atraso');
    expect(spans[0].entity).toBe('PERSON');
  });

  it('threshold alto filtra pessoa e endereço', () => {
    expect(detectPiiBr('cliente Mariana Silva, Rua das Palmeiras 123', 0.9)).toEqual([]);
  });

  it('anti-encoding: token repetido gera span em cada ocorrência', () => {
    const cod = Buffer.from('52998224725').toString('base64');
    const spans = detectPiiBr(`primeiro ${cod} segundo ${cod} fim`);
    expect(spans).toHaveLength(2);
    expect(spans.every((s) => s.entity === 'BR_CPF')).toBe(true);
    const { redacted } = redactPiiBr(`primeiro ${cod} segundo ${cod} fim`);
    expect(redacted).not.toContain(cod);
  });

  it('anti-encoding: token sem PII é preservado', () => {
    const cod = Buffer.from('texto comum qualquer').toString('base64');
    expect(detectPiiBr(`mensagem ${cod} fim`)).toEqual([]);
  });

  it('resolveOverlaps prioriza entidade e span mais longo', () => {
    const spans = resolveOverlaps([
      { start: 0, end: 20, entity: 'PERSON', score: 0.8 },
      { start: 5, end: 16, entity: 'BR_CPF', score: 0.95 },
      { start: 30, end: 40, entity: 'ADDRESS', score: 0.8 },
    ]);
    expect(spans.map((s) => s.entity)).toEqual(['BR_CPF', 'ADDRESS']);
  });

  it('fail-closed: erro de detecção vira PiiBlockedError', () => {
    expect(() =>
      prepareForExternalProvider(null as unknown as string, { legalBasisRegistered: true }),
    ).toThrow(PiiBlockedError);
    const err = new PiiBlockedError('bloqueado');
    expect(err.code).toBe('PII_BLOCKED');
    expect(err.name).toBe('PiiBlockedError');
  });
});

describe('pii-recognizers-br — validação Fase 1 (regressões)', () => {
  it('telefone nu de 11 dígitos não vira CPF mesmo com checksum coincidente', () => {
    const spans = detectPiiBr('anotado: telefone 71913069397 registrado');
    expect(spans.map((s) => s.entity)).toContain('PHONE_BR');
    expect(spans.map((s) => s.entity)).not.toContain('BR_CPF');
  });

  it('chave Pix por e-mail é rotulada PIX_KEY', () => {
    const spans = detectPiiBr('valor pix ana.santos561@example.com ok');
    expect(spans.map((s) => s.entity)).toContain('PIX_KEY');
  });
});
