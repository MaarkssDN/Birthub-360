import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildDeterministicNextBestAction,
  mapPredictiveNbaToCardData,
  predictiveScoringNbaService,
  resolveDeterministicFallbackReason,
  type PredictiveNbaParams,
  type PredictiveNextBestActionResult,
} from '../../../../src/features/intelligence/services/PredictiveScoringNbaService.js';
import { logger } from '../../../../src/lib/logger.js';

/**
 * R-Q6-4B — fallback determinístico do NBA + alinhamento do contrato.
 *
 * O gateway (`src/lib/ai/gateway.js`) é mockado com o original preservado
 * (`importOriginal`): só `litellmProvider` e `getAiModel` são substituídos,
 * controlados por `mockState`, para exercitar cada elo da cadeia de
 * degradação LiteLLM → AI Gateway → determinístico sem nenhuma chave real.
 */
const mockState = vi.hoisted(() => ({
  litellmConfigured: false,
  litellmThrows: false,
  litellmEmptyContent: false,
  gatewayThrows: false,
  gatewayInvokeThrows: false,
}));

vi.mock('../../../../src/lib/ai/gateway.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../../../src/lib/ai/gateway.js')>();
  return {
    ...actual,
    litellmProvider: {
      isConfigured: () => mockState.litellmConfigured,
      chatCompletion: async () => {
        if (mockState.litellmThrows) {
          throw new Error('LiteLLM indisponível (mock)');
        }
        if (mockState.litellmEmptyContent) {
          return { choices: [{ message: { content: '' } }] };
        }
        return {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  recommendedAction: 'Ação do LiteLLM (mock)',
                  actionType: 'email',
                  priority: 'Baixa',
                  suggestedDueDateDays: 3,
                  summaryBulletPoints: ['Via LiteLLM'],
                }),
              },
            },
          ],
        };
      },
    },
    getAiModel: () => {
      if (mockState.gatewayThrows) {
        throw new Error(
          'Nenhum motor de IA configurado. Defina GROQ_API_KEY (gratuito, console.groq.com) ou OPENAI_API_KEY no .env.',
        );
      }
      return {
        invoke: async () => {
          if (mockState.gatewayInvokeThrows) {
            throw new Error('invoke falhou (mock)');
          }
          return {
            content: JSON.stringify({
              recommendedAction: 'Ação do gateway (mock)',
              actionType: 'meeting',
              priority: 'Alta',
              suggestedDueDateDays: 1,
              summaryBulletPoints: ['Via gateway'],
            }),
            response_metadata: {
              model: 'local-llama3-fast',
              tokenUsage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
            },
          };
        },
      };
    },
  };
});

function baseParams(overrides: Partial<PredictiveNbaParams> = {}): PredictiveNbaParams {
  return {
    leadId: 'lead_test_1',
    organizationId: 'org_test_1',
    leadName: 'Carlos Silva',
    companyName: 'TechCorp Brasil',
    stage: 'Lead Recebido',
    recentNotes: 'Cliente pediu desconto de 15% para fechar ainda esta semana.',
    lastInteractionDaysAgo: 1,
    ...overrides,
  };
}

function aiResult(
  overrides: Partial<PredictiveNextBestActionResult> = {},
): PredictiveNextBestActionResult {
  return {
    recommendedAction: 'Enviar proposta revisada com foco em ROI',
    actionType: 'proposal_revision',
    priority: 'Alta',
    suggestedDueDateDays: 1,
    suggestedMessageTemplate: 'Olá Carlos, segue a proposta revisada...',
    keyRiskDetected: 'Cliente avalia proposta mais barata do concorrente',
    summaryBulletPoints: ['Pediu revisão na taxa de instalação', 'Demonstrou interesse'],
    source: 'ai',
    ...overrides,
  };
}

describe('buildDeterministicNextBestAction — builder por classe de estágio', () => {
  it('Proposta Enviada → proposal_revision, 1 dia, Média (fonte: regra do irmão)', () => {
    const result = buildDeterministicNextBestAction(
      baseParams({ stage: 'Proposta Enviada' }),
    );
    expect(result.actionType).toBe('proposal_revision');
    expect(result.suggestedDueDateDays).toBe(1);
    expect(result.priority).toBe('Média');
    expect(result.source).toBe('deterministic');
    expect(result.recommendedAction).toContain('proposta');
  });

  it.each(['Reunião Agendada', 'Call/Visita Agendada'])(
    '%s → meeting, 1 dia (fonte: regra do irmão)',
    (stage) => {
      const result = buildDeterministicNextBestAction(baseParams({ stage }));
      expect(result.actionType).toBe('meeting');
      expect(result.suggestedDueDateDays).toBe(1);
      expect(result.source).toBe('deterministic');
    },
  );

  it.each(['Lead Recebido', 'Cadência Iniciada', 'Qualificação (SDR)'])(
    '%s → whatsapp, 1 dia (fonte: regra do irmão — contato direto)',
    (stage) => {
      const result = buildDeterministicNextBestAction(baseParams({ stage }));
      expect(result.actionType).toBe('whatsapp');
      expect(result.suggestedDueDateDays).toBe(1);
      expect(result.source).toBe('deterministic');
    },
  );

  it.each(['Piloto VTECH', 'Piloto Birthub 360 Profile', 'Piloto Logística'])(
    '%s (piloto em andamento) → task, 2 dias, genérico do irmão',
    (stage) => {
      const result = buildDeterministicNextBestAction(baseParams({ stage }));
      expect(result.actionType).toBe('task');
      expect(result.suggestedDueDateDays).toBe(2);
      expect(result.priority).toBe('Média');
      expect(result.source).toBe('deterministic');
    },
  );

  it.each(['Convertido em Oportunidade', 'Nova Oportunidade'])(
    '%s → task, 2 dias, genérico do irmão',
    (stage) => {
      const result = buildDeterministicNextBestAction(baseParams({ stage }));
      expect(result.actionType).toBe('task');
      expect(result.suggestedDueDateDays).toBe(2);
      expect(result.source).toBe('deterministic');
    },
  );

  it.each([
    'Lead Desqualificado',
    'Piloto Birthub 360 Profile - Concluído',
    'Piloto Birthub 360 Profile - Cancelado',
    'Piloto Logístico - Concluído',
    'Piloto Logístico - Cancelado',
    'Negócios Perdidos',
    'Negócios Ganhos',
  ])('%s (terminal) → fallback genérico do irmão, literal', (stage) => {
    const result = buildDeterministicNextBestAction(baseParams({ stage }));
    expect(result.recommendedAction).toBe(
      'Fazer follow-up com o cliente sobre os pontos conversados.',
    );
    expect(result.actionType).toBe('task');
    expect(result.priority).toBe('Média');
    expect(result.suggestedDueDateDays).toBe(2);
    expect(result.source).toBe('deterministic');
    // Genérico literal: bullets = trecho da nota (até 100 chars), como o irmão.
    expect(result.summaryBulletPoints).toEqual([
      'Cliente pediu desconto de 15% para fechar ainda esta semana.',
    ]);
    expect(result.keyRiskDetected).toBeUndefined();
  });

  it('estágio desconhecido → fallback genérico do irmão', () => {
    const result = buildDeterministicNextBestAction(
      baseParams({ stage: 'Etapa Inventada' }),
    );
    expect(result.recommendedAction).toBe(
      'Fazer follow-up com o cliente sobre os pontos conversados.',
    );
    expect(result.actionType).toBe('task');
    expect(result.priority).toBe('Média');
    expect(result.suggestedDueDateDays).toBe(2);
    expect(result.source).toBe('deterministic');
  });

  it('sem interação há >= 7 dias → risco de esfriamento e prioridade Alta', () => {
    const result = buildDeterministicNextBestAction(
      baseParams({ stage: 'Proposta Enviada', lastInteractionDaysAgo: 10 }),
    );
    expect(result.priority).toBe('Alta');
    expect(result.keyRiskDetected).toContain('10 dias');
    expect(result.keyRiskDetected).toContain('esfriamento');
  });

  it('limite do risco: 7 dias eleva, 6 dias não eleva', () => {
    expect(
      buildDeterministicNextBestAction(
        baseParams({ stage: 'Lead Recebido', lastInteractionDaysAgo: 7 }),
      ).priority,
    ).toBe('Alta');
    expect(
      buildDeterministicNextBestAction(
        baseParams({ stage: 'Lead Recebido', lastInteractionDaysAgo: 6 }),
      ).priority,
    ).toBe('Média');
    expect(
      buildDeterministicNextBestAction(
        baseParams({ stage: 'Lead Recebido', lastInteractionDaysAgo: 6 }),
      ).keyRiskDetected,
    ).toBeUndefined();
  });

  it('summaryBulletPoints só com fatos dos inputs; nota cortada em 100 chars', () => {
    const longNote = 'x'.repeat(150);
    const result = buildDeterministicNextBestAction(
      baseParams({
        stage: 'Qualificação (SDR)',
        recentNotes: longNote,
        lastInteractionDaysAgo: 3,
      }),
    );
    expect(result.summaryBulletPoints).toContain('Etapa no funil: Qualificação (SDR).');
    expect(result.summaryBulletPoints).toContain('Última interação há 3 dias.');
    const noteBullet = result.summaryBulletPoints.find((b) => b.startsWith('Nota: '));
    expect(noteBullet).toBe(`Nota: ${'x'.repeat(100)}`);
  });

  it('sem notas e sem dias: bullets só com a etapa; sem template inventado', () => {
    const result = buildDeterministicNextBestAction(
      baseParams({ recentNotes: undefined, lastInteractionDaysAgo: undefined }),
    );
    expect(result.summaryBulletPoints).toEqual(['Etapa no funil: Lead Recebido.']);
    expect(result.suggestedMessageTemplate).toBeUndefined();
  });
});

describe('mapPredictiveNbaToCardData — alinhamento do contrato', () => {
  it.each([
    ['whatsapp', 'whatsapp'],
    ['email', 'email'],
    ['meeting', 'meeting'],
    ['proposal_revision', 'email'],
    ['escalation', 'phone'],
    ['task', 'whatsapp'],
  ] as const)('actionType %s → canal %s', (actionType, channel) => {
    const mapped = mapPredictiveNbaToCardData(
      aiResult({ actionType }),
      baseParams(),
    );
    expect(mapped.recommendedChannel).toBe(channel);
  });

  it.each([
    ['Alta', 'alta'],
    ['Média', 'media'],
    ['Baixa', 'baixa'],
  ] as const)('priority %s → urgency %s', (priority, urgency) => {
    const mapped = mapPredictiveNbaToCardData(aiResult({ priority }), baseParams());
    expect(mapped.urgency).toBe(urgency);
  });

  it('mapeia ação, rationale, template, leadId e source da IA', () => {
    const mapped = mapPredictiveNbaToCardData(aiResult(), baseParams());
    expect(mapped).toEqual({
      leadId: 'lead_test_1',
      action: 'Enviar proposta revisada com foco em ROI',
      rationale:
        'Pediu revisão na taxa de instalação • Demonstrou interesse • Risco: Cliente avalia proposta mais barata do concorrente',
      recommendedChannel: 'email',
      urgency: 'alta',
      suggestedMessageTemplate: 'Olá Carlos, segue a proposta revisada...',
      source: 'ai',
    });
  });

  it('sem bullets nem risco: rationale = action (nunca vazio)', () => {
    const mapped = mapPredictiveNbaToCardData(
      aiResult({ summaryBulletPoints: [], keyRiskDetected: undefined }),
      baseParams(),
    );
    expect(mapped.rationale).toBe('Enviar proposta revisada com foco em ROI');
  });

  it('saída ruim da IA: actionType inválido → task; priority inválida → Média', () => {
    const mapped = mapPredictiveNbaToCardData(
      aiResult({
        actionType: 'proposal' as never,
        priority: 'Urgente' as never,
      }),
      baseParams(),
    );
    expect(mapped.recommendedChannel).toBe('whatsapp');
    expect(mapped.urgency).toBe('media');
    expect(mapped.action).toBe('Enviar proposta revisada com foco em ROI');
  });

  it.each(['', '   ', undefined])(
    'recommendedAction %p → fallback determinístico',
    (recommendedAction) => {
      const mapped = mapPredictiveNbaToCardData(
        aiResult({ recommendedAction: recommendedAction as never }),
        baseParams({ stage: 'Proposta Enviada' }),
      );
      expect(mapped.source).toBe('deterministic');
      expect(mapped.action).toContain('proposta');
      expect(mapped.recommendedChannel).toBe('email');
      expect(mapped.urgency).toBe('media');
    },
  );

  it('repasse de source determinístico vindo do serviço', () => {
    const mapped = mapPredictiveNbaToCardData(
      buildDeterministicNextBestAction(baseParams({ stage: 'Lead Recebido' })),
      baseParams(),
    );
    expect(mapped.source).toBe('deterministic');
    expect(mapped.recommendedChannel).toBe('whatsapp');
    expect(mapped.urgency).toBe('media');
    expect(mapped.leadId).toBe('lead_test_1');
  });
});

describe('resolveDeterministicFallbackReason', () => {
  it('motor tentado → engine-failed', () => {
    expect(
      resolveDeterministicFallbackReason(new Error('boom'), true),
    ).toBe('engine-failed');
  });

  it('nada configurado → no-engine', () => {
    expect(
      resolveDeterministicFallbackReason(
        new Error(
          'Nenhum motor de IA configurado. Defina GROQ_API_KEY (gratuito, console.groq.com) ou OPENAI_API_KEY no .env.',
        ),
        false,
      ),
    ).toBe('no-engine');
  });

  it('gateway com provedor configurado que falha → engine-failed', () => {
    expect(
      resolveDeterministicFallbackReason(
        new Error('Os motores de IA estão indisponíveis (Groq).'),
        false,
      ),
    ).toBe('engine-failed');
  });
});

describe('generateNextBestAction — caminho de fallback do serviço', () => {
  beforeEach(() => {
    mockState.litellmConfigured = false;
    mockState.litellmThrows = false;
    mockState.litellmEmptyContent = false;
    mockState.gatewayThrows = false;
    mockState.gatewayInvokeThrows = false;
    vi.restoreAllMocks();
  });

  it('getAiModel lança sem motor → determinístico com source deterministic (no-engine)', async () => {
    mockState.gatewayThrows = true;
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const result = await predictiveScoringNbaService.generateNextBestAction(
      baseParams({ stage: 'Proposta Enviada' }),
    );
    expect(result.source).toBe('deterministic');
    expect(result.actionType).toBe('proposal_revision');
    const fallbackWarn = warnSpy.mock.calls.find(
      (call) => (call[0] as Record<string, unknown>)?.reason === 'no-engine',
    );
    expect(fallbackWarn).toBeDefined();
    expect((fallbackWarn?.[0] as Record<string, unknown>)?.reason).toBe('no-engine');
  });

  it('LiteLLM configurado mas indisponível + gateway falha → determinístico (engine-failed)', async () => {
    mockState.litellmConfigured = true;
    mockState.litellmThrows = true;
    mockState.gatewayThrows = true;
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const result = await predictiveScoringNbaService.generateNextBestAction(
      baseParams({ stage: 'Lead Recebido' }),
    );
    expect(result.source).toBe('deterministic');
    expect(result.actionType).toBe('whatsapp');
    const fallbackWarn = warnSpy.mock.calls.find(
      (call) => (call[0] as Record<string, unknown>)?.reason === 'engine-failed',
    );
    expect(fallbackWarn).toBeDefined();
  });

  it('LiteLLM indisponível + gateway com invoke que falha → determinístico', async () => {
    mockState.litellmConfigured = true;
    mockState.litellmThrows = true;
    mockState.gatewayInvokeThrows = true;
    const result = await predictiveScoringNbaService.generateNextBestAction(
      baseParams({ stage: 'Reunião Agendada' }),
    );
    expect(result.source).toBe('deterministic');
    expect(result.actionType).toBe('meeting');
  });

  it('LiteLLM responde vazio → cai no gateway e, falhando, no fallback', async () => {
    mockState.litellmConfigured = true;
    mockState.litellmEmptyContent = true;
    mockState.gatewayThrows = true;
    const result = await predictiveScoringNbaService.generateNextBestAction(
      baseParams({ stage: 'Cadência Iniciada' }),
    );
    expect(result.source).toBe('deterministic');
    expect(result.actionType).toBe('whatsapp');
  });

  it('LiteLLM responde → caminho de IA com source ai', async () => {
    mockState.litellmConfigured = true;
    const result = await predictiveScoringNbaService.generateNextBestAction(
      baseParams(),
    );
    expect(result.source).toBe('ai');
    expect(result.recommendedAction).toBe('Ação do LiteLLM (mock)');
  });
});
