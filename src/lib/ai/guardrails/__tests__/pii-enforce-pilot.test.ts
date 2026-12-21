import { describe, expect, it } from 'vitest';
import {
  assessEnforceCriteria,
  enforceExternalPilot,
  type EnforcePilotOptions,
} from '../pii-enforce-pilot.js';
import { PiiBlockedError } from '../pii-recognizers-br.js';

// Piloto sintético isolado aprovado pelo Marcelo (2026-12-13). Nenhum
// texto real; produção segue decisão própria dele.
const READY: EnforcePilotOptions = {
  enabled: true,
  environment: 'synthetic-pilot',
  legalBasisRegistered: true,
  shadowDaysSatisfactory: 7,
  ciGreen: true,
};
const CPF = '529.982.247-25';

describe('enforce piloto — travas fail-closed', () => {
  it('desligado, produção, sem base legal, shadow curto ou sem CI bloqueiam', () => {
    const text = 'texto comum sem dado pessoal';
    expect(() => enforceExternalPilot(text, { ...READY, enabled: false })).toThrow(PiiBlockedError);
    expect(() => enforceExternalPilot(text, { ...READY, environment: 'production' })).toThrow(
      PiiBlockedError,
    );
    expect(() => enforceExternalPilot(text, { ...READY, legalBasisRegistered: false })).toThrow(
      PiiBlockedError,
    );
    expect(() => enforceExternalPilot(text, { ...READY, shadowDaysSatisfactory: 6 })).toThrow(
      PiiBlockedError,
    );
    expect(() => enforceExternalPilot(text, { ...READY, ciGreen: false })).toThrow(PiiBlockedError);
  });

  it('falha de detecção, teto, sensível e dúvida (revisão) bloqueiam', () => {
    expect(() =>
      enforceExternalPilot('texto', {
        ...READY,
        detect: () => {
          throw new Error('falha injetada');
        },
      }),
    ).toThrow(PiiBlockedError);
    expect(() => enforceExternalPilot('x'.repeat(50), { ...READY, maxChars: 10 })).toThrow(
      PiiBlockedError,
    );
    expect(() =>
      enforceExternalPilot('relatorio de diagnostico do paciente anexado', READY),
    ).toThrow(PiiBlockedError);
    // CEP sem contexto é banda de revisão: dúvida restritiva bloqueia.
    expect(() => enforceExternalPilot('codigo 14010-000 solto no relatorio', READY)).toThrow(
      PiiBlockedError,
    );
  });
});

describe('enforce piloto — preservação aprovada e redação', () => {
  it('preserva e-mail institucional genérico e organização sem pessoa', () => {
    const result = enforceExternalPilot(
      'cliente Atlas Gerenciadora, fale com contato@empresa.example em Ribeirao Preto',
      READY,
    );
    expect(result.redacted).toContain('contato@empresa.example');
    expect(result.redacted).toContain('Atlas Gerenciadora');
    expect(result.preservedCounts.EMAIL_ADDRESS).toBe(1);
    expect(result.preservedCounts.PERSON).toBe(1);
  });

  it('redige e-mail pessoal, CPF e documento', () => {
    const result = enforceExternalPilot(
      `cliente Mariana Silva, e-mail mariana.silva@provedor.com.br, CPF ${CPF}, RG 12.345.678-9`,
      READY,
    );
    expect(result.redacted).not.toContain('mariana.silva@provedor.com.br');
    expect(result.redacted).not.toContain(CPF);
    expect(result.redacted).not.toContain('12.345.678-9');
    expect(result.redactedCounts.BR_CPF).toBe(1);
  });

  it('endereço comercial público preserva; residencial e ambíguo redigem', () => {
    const comercial = enforceExternalPilot('filial na Rua das Palmeiras, 123 - Centro', READY);
    expect(comercial.redacted).toContain('Rua das Palmeiras');
    expect(comercial.preservedCounts.ADDRESS).toBe(1);

    const residencial = enforceExternalPilot(
      'residencia na Rua das Palmeiras, 123 - Centro',
      READY,
    );
    expect(residencial.redacted).not.toContain('Rua das Palmeiras');

    const ambiguo = enforceExternalPilot('entrega na Rua das Palmeiras, 123 - Centro', READY);
    expect(ambiguo.redacted).not.toContain('Rua das Palmeiras');
  });

  it('nomes/documentos ambíguos: telefone com contexto não vira CPF, Pix EVP redige', () => {
    const result = enforceExternalPilot(
      'telefone 71913069397 e chave Pix 123e4567-e12b-42d1-a456-426655440000',
      READY,
    );
    expect(result.redacted).not.toContain('71913069397');
    expect(result.redacted).not.toContain('123e4567');
    expect(result.redactedCounts.PIX_KEY).toBe(1);
  });
});

describe('critérios aprovados pelo Marcelo', () => {
  it('aprova só com todos os limiares e reprova cada desvio', () => {
    const ok = {
      tier1Recall: 0.995,
      evaluationLeakage: 0.005,
      falsePositiveRate: 0.01,
      syntheticCanaryLeakage: 0,
      legacyLossRate: 0,
      shadowDaysSatisfactory: 7,
      ciGreen: true,
    };
    expect(assessEnforceCriteria(ok)).toEqual({ approved: true, failures: [] });
    expect(assessEnforceCriteria({ ...ok, tier1Recall: 0.98 }).approved).toBe(false);
    expect(assessEnforceCriteria({ ...ok, evaluationLeakage: 0.02 }).approved).toBe(false);
    expect(assessEnforceCriteria({ ...ok, falsePositiveRate: 0.03 }).approved).toBe(false);
    expect(assessEnforceCriteria({ ...ok, syntheticCanaryLeakage: 0.01 }).approved).toBe(false);
    expect(assessEnforceCriteria({ ...ok, legacyLossRate: 0.01 }).approved).toBe(false);
    expect(assessEnforceCriteria({ ...ok, shadowDaysSatisfactory: 6 }).approved).toBe(false);
    expect(assessEnforceCriteria({ ...ok, ciGreen: false }).approved).toBe(false);
    // Nos limiares exatos aprovados, aprova.
    expect(
      assessEnforceCriteria({
        ...ok,
        tier1Recall: 0.99,
        evaluationLeakage: 0.01,
        falsePositiveRate: 0.02,
      }).approved,
    ).toBe(true);
    expect(assessEnforceCriteria({ ...ok, tier1Recall: 0 }).failures).toEqual([
      'recall Tier 1 abaixo de 99%',
    ]);
    expect(assessEnforceCriteria({ ...ok, ciGreen: false }).failures).toEqual([
      'CI verde não declarado',
    ]);
    expect(
      assessEnforceCriteria({ ...ok, shadowDaysSatisfactory: 6 }).failures,
    ).toEqual(['shadow diário satisfatório abaixo de 7 dias']);
    expect(
      assessEnforceCriteria({ ...ok, syntheticCanaryLeakage: 0.01 }).failures,
    ).toEqual(['canário sintético com vazamento']);
    expect(assessEnforceCriteria({ ...ok, legacyLossRate: 0.01 }).failures).toEqual([
      'perda vs. legado acima de 0%',
    ]);
    expect(
      assessEnforceCriteria({ ...ok, evaluationLeakage: 0.02 }).failures,
    ).toEqual(['vazamento de avaliação acima de 1%']);
    expect(
      assessEnforceCriteria({ ...ok, falsePositiveRate: 0.03 }).failures,
    ).toEqual(['falsos positivos acima de 2%']);
  });
});
