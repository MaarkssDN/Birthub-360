import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { invokeMock, logAiUsageMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  logAiUsageMock: vi.fn(async () => {}),
}));

vi.mock('../../../../lib/ai/gateway.js', () => ({
  getAiModel: () => ({ invoke: invokeMock }),
  cleanAndParseJson: (content: string) => JSON.parse(content),
  logAiUsage: logAiUsageMock,
}));

import { evaluateConversationCoaching } from '../coachingEvaluation.service.js';
import { extractConversationIntelligence } from '../conversationIntelligence.service.js';
import {
  MEETING_SYNTHESIS_TIMEOUT_MS,
  synthesizeMeetingWithDeadline,
} from '../meetingSynthesisCall.js';
import { transcribeAudioWithWhisper } from '../whisperTranscription.service.js';

const okResponse = (content: string) => ({
  content,
  response_metadata: { model: 'fake', tokenUsage: { totalTokens: 1 } },
});

describe('copiloto signal/deadline (H70)', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    logAiUsageMock.mockClear();
    process.env.OPENAI_API_KEY = 'test-key';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.OPENAI_API_KEY;
  });

  it('intelligence: signal já abortado rejeita sem chamar o modelo', async () => {
    const controller = new AbortController();
    controller.abort(new Error('cancelado pelo chamador'));
    await expect(
      extractConversationIntelligence('texto', { signal: controller.signal }),
    ).rejects.toThrow('cancelado pelo chamador');
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('intelligence: deadline rejeita sem logar uso nem parsear', async () => {
    invokeMock.mockImplementation(() => new Promise(() => {}));
    await expect(extractConversationIntelligence('texto', { timeoutMs: 10 })).rejects.toMatchObject(
      { name: 'TimeoutError' },
    );
    expect(logAiUsageMock).not.toHaveBeenCalled();
  });

  it('coaching: abort durante invoke rejeita sem logar uso', async () => {
    invokeMock.mockImplementation(() => new Promise(() => {}));
    const controller = new AbortController();
    const pending = evaluateConversationCoaching('texto', { signal: controller.signal });
    controller.abort(new Error('job cancelado'));
    await expect(pending).rejects.toThrow('job cancelado');
    expect(logAiUsageMock).not.toHaveBeenCalled();
  });

  it('timeoutMs inválido rejeita sem chamar o modelo', async () => {
    await expect(extractConversationIntelligence('texto', { timeoutMs: 0 })).rejects.toThrow(
      'timeoutMs',
    );
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('caminho feliz preservado com options', async () => {
    invokeMock.mockResolvedValue(okResponse('{"objections":[]}'));
    const out = await extractConversationIntelligence('texto', { timeoutMs: 5_000 });
    expect(out.objections).toEqual([]);
    expect(logAiUsageMock).toHaveBeenCalledTimes(1);
  });

  it('whisper: fetch recebe signal e abort do chamador propaga', async () => {
    const fetchMock = vi.fn(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(init.signal.reason), {
            once: true,
          });
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const pending = transcribeAudioWithWhisper(Buffer.from('audio'), 'audio/webm', {
      signal: controller.signal,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    controller.abort(new Error('download cancelado'));
    await expect(pending).rejects.toThrow('download cancelado');
  });

  it('whisper: deadline próprio aborta fetch travado', async () => {
    const fetchMock = vi.fn(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(init.signal.reason), {
            once: true,
          });
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      transcribeAudioWithWhisper(Buffer.from('audio'), 'audio/webm', { timeoutMs: 10 }),
    ).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('whisper: signal já abortado não chama fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    controller.abort(new Error('já cancelado'));
    await expect(
      transcribeAudioWithWhisper(Buffer.from('audio'), 'audio/webm', {
        signal: controller.signal,
      }),
    ).rejects.toThrow('já cancelado');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('synthesis: deadline rejeita porta travada sem persistir resultado', async () => {
    const port = { synthesizeMeeting: vi.fn(() => new Promise<never>(() => {})) };
    await expect(
      synthesizeMeetingWithDeadline(
        port,
        { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
        { timeoutMs: 10 },
      ),
    ).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(port.synthesizeMeeting).toHaveBeenCalledTimes(1);
  });

  it('synthesis: signal já abortado não chama a porta', async () => {
    const port = { synthesizeMeeting: vi.fn() };
    const controller = new AbortController();
    controller.abort(new Error('job cancelado'));
    await expect(
      synthesizeMeetingWithDeadline(
        port,
        { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
        { signal: controller.signal },
      ),
    ).rejects.toThrow('job cancelado');
    expect(port.synthesizeMeeting).not.toHaveBeenCalled();
  });

  it('synthesis: caminho feliz repassa input e retorna saída validada sem campos extras', async () => {
    const output = {
      executiveSummary: 'ok',
      keyPainsIdentified: ['dor'],
      agreedPoints: [],
      unresolvedObjections: [],
      actionItems: [{ assignee: 'A', description: 'follow-up', deadlineDays: 2 }],
      sentimentScore: 'Positivo',
      risks: ['campo divergente não persiste'],
    };
    const port = { synthesizeMeeting: vi.fn(async () => output) };
    const input = { meetingTitle: 'R', participants: ['A'], rawTranscript: 'texto' };
    await expect(
      synthesizeMeetingWithDeadline(port as never, input, { timeoutMs: 5_000 }),
    ).resolves.toEqual({
      executiveSummary: 'ok',
      keyPainsIdentified: ['dor'],
      agreedPoints: [],
      unresolvedObjections: [],
      actionItems: [{ assignee: 'A', description: 'follow-up', deadlineDays: 2 }],
      sentimentScore: 'Positivo',
    });
    expect(port.synthesizeMeeting).toHaveBeenCalledWith(input);
  });

  it('synthesis: entrada divergente (transcript/leadId) rejeita sem chamar a porta', async () => {
    const port = { synthesizeMeeting: vi.fn() };
    await expect(
      synthesizeMeetingWithDeadline(port as never, { transcript: 'texto', leadId: 'l1' } as never),
    ).rejects.toMatchObject({ name: 'MeetingSynthesisContractError' });
    expect(port.synthesizeMeeting).not.toHaveBeenCalled();
  });

  it('synthesis: saída divergente (summary/risks) rejeita em vez de persistir resumo fora do contrato', async () => {
    const port = {
      synthesizeMeeting: vi.fn(async () => ({ summary: 'ok', actionItems: [], risks: [] })),
    };
    await expect(
      synthesizeMeetingWithDeadline(
        port as never,
        { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
        { timeoutMs: 5_000 },
      ),
    ).rejects.toThrow('sentimentScore');
    expect(port.synthesizeMeeting).toHaveBeenCalledTimes(1);
  });

  it('synthesis: sentiment/actionItem malformados rejeitam nomeando o campo', async () => {
    const base = {
      executiveSummary: 'ok',
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      actionItems: [{ title: 'sem assignee/description' }],
      sentimentScore: 'Positivo',
    };
    const port = { synthesizeMeeting: vi.fn(async () => base) };
    await expect(
      synthesizeMeetingWithDeadline(
        port as never,
        { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
        { timeoutMs: 5_000 },
      ),
    ).rejects.toThrow('actionItems.assignee');
  });

  it('synthesis: fallback genérico do chatbook rejeita em vez de persistir resumo fabricado', async () => {
    const port = {
      synthesizeMeeting: vi.fn(async () => ({
        executiveSummary: 'Reunião realizada com o cliente para alinhamento de oportunidades.',
        keyPainsIdentified: [],
        agreedPoints: [],
        unresolvedObjections: [],
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
        ],
        sentimentScore: 'Neutro / Cauteloso',
      })),
    };
    await expect(
      synthesizeMeetingWithDeadline(
        port as never,
        { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
        { timeoutMs: 5_000 },
      ),
    ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
  });

  it('synthesis: fallback reescrito de um lado só (resumo ou ação) continua rejeitado', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const variants = [
      // resumo reescrito genérico + ação exata
      {
        ...shell,
        executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
        ],
      },
      // resumo exato (caixa/acento/pontuação variados) + ação reescrita
      {
        ...shell,
        executiveSummary: 'REUNIAO realizada com o cliente, para alinhamento de oportunidades',
        actionItems: [{ assignee: 'Comercial', description: 'Agendar nova conversa' }],
      },
      // marcador explícito da fonte, mesmo com conteúdo
      {
        ...shell,
        executiveSummary: 'Resumo qualquer',
        keyPainsIdentified: ['custo de frete'],
        actionItems: [],
        degraded: true,
      },
    ];
    for (const variant of variants) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: fallback genérico longo ou com dígito genérico continua rejeitado', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const variants = [
      // resumo genérico longo (>140) + ação exata: comprimento não é especificidade
      {
        ...shell,
        executiveSummary:
          'Reunião realizada com o cliente para alinhamento de oportunidades comerciais, ' +
          'discussão de próximos passos, fortalecimento do relacionamento, entendimento das ' +
          'necessidades e avaliação de possíveis soluções para continuidade da parceria.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
        ],
      },
      // dígito genérico nos dois lados ("2 oportunidades", "7 dias")
      {
        ...shell,
        executiveSummary:
          'Reunião 1 com o cliente para alinhamento de 2 oportunidades nos próximos 7 dias.',
        actionItems: [
          {
            assignee: 'Equipe Comercial',
            description: 'Realizar follow-up pós-reunião nos próximos 7 dias',
          },
        ],
      },
      // resumo genérico curto + ação genérica longa (>80) com dígito
      {
        ...shell,
        executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
        actionItems: [
          {
            assignee: 'Equipe Comercial',
            description:
              'Realizar follow-up pós-reunião com o cliente nos próximos 7 dias para ' +
              'alinhamento comercial, continuidade do relacionamento e acompanhamento das oportunidades.',
          },
        ],
      },
    ];
    for (const variant of variants) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: fallback com sinônimos/conjugações genéricas continua rejeitado', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const variants = [
      // sinônimos de alinhamento fora do vocabulário original + ação sinônima
      {
        ...shell,
        executiveSummary:
          // "caminhos"/"conjunto"/"compartilhado" saíram da frase: viraram
          // objeto/papel nomeado (testes IMPACTO/CONJUNTO/FEMININOS-6) e,
          // somados a trocar/crescimento, passavam do limiar residual
          'Bate-papo proveitoso para sincronizar expectativas, trocar ideias e explorar ' +
          'crescimento mútuo.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Dar retorno ao cliente na próxima semana' },
        ],
      },
      // verbos conjugados (conversamos/nivelar/mapear/aprofundar)
      {
        ...shell,
        executiveSummary:
          'Conversamos para nivelar visões, mapear possibilidades e aprofundar o ' +
          'entendimento sobre alternativas futuras.',
        actionItems: [{ assignee: 'Comercial', description: 'Voltar a falar com o cliente' }],
      },
      {
        ...shell,
        executiveSummary:
          // "potencial" saiu da frase: virou objeto nomeado (teste IMPACTO) e,
          // somado a sinergias/colaboração, passava do limiar residual
          'Encontro frutífero e esclarecedor, com diálogo aberto sobre sinergias, ' +
          'colaboração e próximos desdobramentos.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Marcar nova conversa com a equipe' },
        ],
      },
      // conjugações de alinhar/discutir/avaliar + acompanhamento como substantivo
      {
        ...shell,
        executiveSummary:
          'Alinhamos expectativas, discutimos alternativas e avaliamos possibilidades ' +
          'de continuidade da parceria.',
        actionItems: [{ assignee: 'Comercial', description: 'Prosseguir com o acompanhamento' }],
      },
    ];
    for (const variant of variants) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: decisão/evento específico com vocabulário genérico não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const variants = [
      // decisão específica mesmo cercada de vocabulário de alinhamento
      {
        ...shell,
        executiveSummary: 'Cliente aprovou seguir para a próxima etapa após o alinhamento.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
        ],
      },
      // reclamação/atraso/cotação são conteúdo próprio, não alinhamento
      {
        ...shell,
        executiveSummary:
          'Reunião para sincronizar expectativas: cliente reclamou do atraso e pediu cotação nova.',
        actionItems: [{ assignee: 'Equipe Comercial', description: 'Dar retorno ao cliente' }],
      },
      // ação sinônima com objeto concreto passa
      {
        ...shell,
        executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
        actionItems: [
          {
            assignee: 'Equipe Comercial',
            description: 'Dar retorno com a cotação revisada do frete',
          },
        ],
      },
      // piloto/homologação são objeto concreto, mesmo com verbos genéricos
      {
        ...shell,
        executiveSummary: 'Conversamos sobre o piloto de homologação e os próximos passos.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Voltar a falar com o cliente' },
        ],
      },
    ];
    for (const variant of variants) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
  });

  it('synthesis: substantivo específico derivado de radical genérico não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    const variants = [
      // mape-/trat-/program-/defin- absorviam o substantivo específico
      {
        ...shell,
        executiveSummary: 'Mapeamento de campos alinhado com o cliente.',
        actionItems: genericAction,
      },
      {
        ...shell,
        executiveSummary: 'Programa de fidelidade alinhado com o cliente.',
        actionItems: genericAction,
      },
      {
        ...shell,
        executiveSummary: 'Tratamento da objeção alinhado com o cliente.',
        actionItems: genericAction,
      },
      {
        ...shell,
        executiveSummary: 'Definição do escopo alinhada com o cliente.',
        actionItems: genericAction,
      },
      // marc-/prospec-/negoci- idem: marca, prospecção e negociação são objeto
      {
        ...shell,
        executiveSummary: 'Identidade da nova marca alinhada com o cliente.',
        actionItems: genericAction,
      },
      {
        ...shell,
        executiveSummary: 'Prospecção de clientes alinhada com a equipe.',
        actionItems: genericAction,
      },
      {
        ...shell,
        executiveSummary: 'Negociação comercial alinhada com o cliente.',
        actionItems: genericAction,
      },
      // ação genérica com objeto específico derivado também passa
      {
        ...shell,
        executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Retomar o mapeamento de campos' },
        ],
      },
      {
        ...shell,
        executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Agendar o programa de fidelidade' },
        ],
      },
    ];
    for (const variant of variants) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
  });

  it('synthesis: substantivo derivado fora da lista não é fallback; núcleo genérico segue rejeitado', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // abord-/interag-/engaj-/particip-/expans-/cresc-/otimiz-/efici-/revis-/explic-
    // absorviam o substantivo específico fora da lista auditável anterior
    const specific = [
      'Interação com cliente alinhada sobre a abordagem comercial.',
      'Engajamento alinhado com participação da equipe comercial.',
      'Expansão e crescimento alinhados com o cliente comercial.',
      'Otimização e eficiência alinhadas com a equipe comercial.',
      'Revisão e explicação alinhadas com o cliente comercial.',
      'Comercialização e promoção alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a abordagem e a interação comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // substantivo do núcleo de alinhamento (singular e plural) segue genérico
    const generic = [
      'Alinhamento do relacionamento e acompanhamento do cliente comercial.',
      'Fortalecimento do entendimento e planejamento comercial com cliente.',
      'Alinhamentos e relacionamentos comerciais com acompanhamento do cliente.',
      'Avaliações e apresentações comerciais de soluções e necessidades do cliente.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: sinergia/alternativa/cenário sem sufixo produtivo não são fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // sinerg-/alternativ-/cenario absorviam o substantivo sem sufixo nominal
    // produtivo (-ia/-iva/-ário não é morfologia segura: produtiva/construtiva
    // são adjetivo genérico)
    const specific = [
      'Sinergia e alternativa alinhadas com o cliente comercial.',
      'Cenário e sinergia alinhados com a equipe comercial.',
      'Alternativas e cenários alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a sinergia e a alternativa comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // objeto único cercado de alinhamento e adjetivo -iva genérico seguem fallback
    const generic = [
      'Alinhamento comercial com cliente sobre sinergia e próximos passos.',
      'Alinhamento comercial com cliente sobre alternativa e próximos passos.',
      'Alinhamento comercial com cliente sobre cenário e próximos passos.',
      'Conversa produtiva e construtiva alinhada com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: impacto/benefício/potencial/caminho/horizonte/perspectiva não são fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // impact-/benefic-/potencial/caminh-/horizont-/perspectiv- absorviam o
    // substantivo sem sufixo nominal produtivo
    const specific = [
      'Impacto e benefício alinhados com o cliente comercial.',
      'Potencial e caminho alinhados com a equipe comercial.',
      'Horizonte e perspectiva alinhados com o cliente comercial.',
      'Impactos, benefícios e potenciais alinhados com o cliente comercial.',
      'Caminhos, horizontes e perspectivas alinhados com a equipe comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o impacto e o benefício comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // objeto único cercado de alinhamento segue fallback pelo limiar residual
    const generic = [
      'Alinhamento comercial com cliente sobre impacto e próximos passos.',
      'Alinhamento comercial com cliente sobre benefício e próximos passos.',
      'Alinhamento comercial com cliente sobre potencial e próximos passos.',
      'Alinhamento comercial com cliente sobre caminho e próximos passos.',
      'Alinhamento comercial com cliente sobre horizonte e próximos passos.',
      'Alinhamento comercial com cliente sobre perspectiva e próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FRASE-CURTA dois objetos abstratos não escapam do fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // dois objetos da lista/morfologia em frase curta (<=4 tokens de conteúdo)
    // inflavam o residual proporcional e passavam como específico, mesmo na
    // casca vazia do fallback com ação genérica
    const generic = [
      'Alinhamento de impacto e benefício.',
      'Impacto e benefício com o cliente.',
      'Sinergia e alternativa comercial.',
      'Expansão e crescimento comercial.',
      'Alinhamento sobre cenário e perspectiva.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    generic.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [{ assignee: 'Equipe Comercial', description: 'Retomar impacto e benefício' }],
    });
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
    // dois objetos com complemento próprio ou frase com conteúdo ao redor
    // seguem específico fino, não fallback
    const specific = [
      'Impacto e benefício alinhados com o cliente comercial.',
      'Alinhamento de impacto financeiro e benefício fiscal com cliente.',
      'Impactos, benefícios e potenciais alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
  });

  it('synthesis: TRES-OBJETOS abstratos em frase curta não escapam do fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // enumerar três objetos abstratos sem complemento não é especificidade:
    // o residual proporcional alto segue artefato da frase curta
    const generic = [
      'Impacto, benefício e potencial.',
      'Alinhamento de impacto, benefício e potencial.',
      'Sinergia, alternativa e cenário comercial.',
      'Impactos, benefícios e potenciais com cliente.',
      'Expansão, crescimento e abordagem comercial.',
      'Impacto, benefício e potencial com cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    generic.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        { assignee: 'Equipe Comercial', description: 'Retomar impacto, benefício e potencial' },
      ],
    });
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
    // três objetos com complemento próprio, objeto específico da lista ou
    // conteúdo ao redor seguem específico fino, não fallback
    const specific = [
      'Impacto financeiro, benefício fiscal e potencial tributário com cliente.',
      'Mapeamento, programa e escopo alinhados com cliente.',
      'Impactos, benefícios e potenciais alinhados com o cliente comercial.',
      'Caminhos, horizontes e perspectivas alinhados com a equipe comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
  });

  it('synthesis: QUATRO-OBJETOS abstratos em frase curta não escapam do fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // enumerar quatro ou mais objetos abstratos sem complemento também não é
    // especificidade: a lista longa só infla o residual proporcional
    const generic = [
      'Impacto, benefício, potencial e caminho.',
      'Alinhamento de impacto, benefício, potencial e caminho.',
      'Sinergia, alternativa, cenário e perspectiva comercial.',
      'Impactos, benefícios, potenciais e caminhos com cliente.',
      'Expansão, crescimento, abordagem e interação comercial.',
      'Impacto, benefício, potencial, caminho, horizonte e perspectiva.',
      'Alinhamento de sinergia, alternativa, cenário, perspectiva e horizonte.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    generic.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar impacto, benefício, potencial e caminho',
        },
      ],
    });
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
    // quatro objetos com complemento próprio ou objeto específico da lista
    // seguem específico fino, não fallback (cerco genérico é ENUMERACAO)
    const specific = [
      'Impacto financeiro, benefício fiscal, potencial tributário e caminho regulatório com cliente.',
      'Mapeamento, programa, escopo e requisito alinhados com cliente.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
  });

  it('synthesis: ENUMERACAO abstrata com genéricos ao redor não escapa do fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // enumeração longa (4+ abstratos) cercada de três tokens genéricos:
    // cercar a lista de alinhamento/cliente/comercial não cria conteúdo
    const generic = [
      'Alinhamento comercial de impacto, benefício, potencial e caminho com cliente.',
      'Reunião comercial sobre sinergia, alternativa, cenário e perspectiva com cliente.',
      'Impactos, benefícios, potenciais e caminhos alinhados com o cliente comercial.',
      'Caminhos, horizontes, perspectivas e sinergias alinhados com a equipe comercial.',
      'Expansão, crescimento, abordagem e interação alinhadas com o cliente comercial.',
      'Alinhamento comercial de impacto, benefício, potencial, caminho e horizonte com cliente.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    generic.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar impacto, benefício, potencial e caminho com cliente comercial',
        },
      ],
    });
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
    // complemento próprio, objeto específico da lista e enumeração menor
    // com o mesmo cerco genérico seguem específico fino, não fallback
    const specific = [
      'Impacto financeiro, benefício fiscal, potencial tributário e caminho regulatório com cliente.',
      'Mapeamento, programa, escopo e requisito alinhados com cliente.',
      'Impactos, benefícios e potenciais alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
  });

  it('synthesis: ENUMERACAO-GENERICOS 4+ genéricos ao redor não escapa do fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // enumeração longa (4+ abstratos) cercada de quatro ou mais tokens
    // genéricos: inflar o cerco de alinhamento não cria conteúdo próprio
    const generic = [
      'Alinhamento comercial em reunião de impacto, benefício, potencial e caminho com cliente.',
      'Reunião comercial com equipe sobre sinergia, alternativa, cenário e perspectiva com cliente.',
      'Impactos, benefícios, potenciais e caminhos alinhados com o cliente comercial em reunião com equipe.',
      'Caminhos, horizontes, perspectivas e sinergias alinhados em reunião comercial com a equipe e o cliente sobre próximos passos.',
      'Expansão, crescimento, abordagem e interação alinhadas em conversa comercial com o cliente e a equipe.',
      'Alinhamento comercial em reunião com equipe de impacto, benefício, potencial, caminho e horizonte com cliente sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    generic.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description:
            'Retomar impacto, benefício, potencial e caminho com cliente comercial em reunião com equipe',
        },
      ],
    });
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
    // complemento próprio, objeto específico da lista, sinal concreto e
    // enumeração menor com o mesmo cerco genérico seguem específico fino
    const specific = [
      'Impacto financeiro, benefício fiscal, potencial tributário e caminho regulatório alinhados em reunião comercial com cliente e equipe.',
      'Mapeamento, programa, escopo e requisito alinhados em reunião comercial com cliente e equipe.',
      'Impacto, benefício, potencial e caminho do contrato alinhados em reunião comercial com cliente e equipe.',
      'Impactos, benefícios e potenciais alinhados com o cliente comercial em reunião.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
  });

  it('synthesis: RESIDUAL substantivo abstrato fora das listas não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // avanc-/progress-/dialog-/debat-/analis-/melhor-/detalh-/
    // sincron-/prepar- absorviam o substantivo abstrato sem sufixo nominal
    // produtivo e fora das listas auditáveis anteriores
    const specific = [
      'Avanço e progresso alinhados com o cliente comercial.',
      'Diálogo e debate alinhados com a equipe comercial.',
      'Análise e melhoria alinhadas com o cliente comercial.',
      'Detalhe e sincronia alinhados com a equipe comercial.',
      'Preparo e avanço alinhados com o cliente comercial.',
      'Avanços, progressos e diálogos alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o avanço e o progresso comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // objeto único cercado de alinhamento, enumeração curta dos mesmos
    // abstratos e adjetivo derivado seguem fallback
    const generic = [
      'Alinhamento comercial com cliente sobre avanço e próximos passos.',
      'Alinhamento comercial com cliente sobre progresso e próximos passos.',
      'Alinhamento comercial com cliente sobre diálogo e próximos passos.',
      'Alinhamento de avanço e progresso.',
      'Avanço, progresso, diálogo e debate com cliente comercial.',
      'Conversa progressiva e construtiva alinhada com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: CHAMADA substantivo residual chamada/comércio não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // chamad-/comerc- absorviam chamada/comércio, substantivos sem sufixo
    // nominal produtivo e fora das listas auditáveis anteriores
    const specific = [
      'Chamada e comércio alinhados com o cliente comercial.',
      'Comércio e chamada alinhados com a equipe comercial.',
      'Chamadas, comércios e avanço alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a chamada e o comércio comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // objeto único cercado de alinhamento e enumeração curta dos mesmos
    // abstratos seguem fallback
    const generic = [
      'Alinhamento comercial com cliente sobre chamada e próximos passos.',
      'Alinhamento comercial com cliente sobre comércio e próximos passos.',
      'Alinhamento de chamada e comércio.',
      'Chamada, comércio, avanço e progresso com cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: CONJUNTO substantivo residual conjunto não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // conjunt- absorvia conjunto, substantivo sem sufixo nominal produtivo e
    // fora das listas auditáveis anteriores
    const specific = [
      'Conjunto e chamada alinhados com o cliente comercial.',
      'Chamada e conjunto alinhados com a equipe comercial.',
      'Conjuntos, chamadas e avanço alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o conjunto e a chamada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // objeto único cercado de alinhamento, enumeração curta e uso adjetival
    // cercado de genéricos seguem fallback
    const generic = [
      'Alinhamento comercial com cliente sobre conjunto e próximos passos.',
      'Alinhamento de conjunto e chamada.',
      'Conjunto, chamada, avanço e progresso com cliente comercial.',
      'Conversa para crescimento mútuo conjunto com cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: SUBSTANTIVO-FORA cultivo/tratativa e concreto fora das listas não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // cultiv-/trat- absorviam cultivo/tratativa (abstratos) e
    // chamad-/mercad-/client-/prospec- absorviam chamado/mercadoria/
    // clientela/prospecto (concretos), substantivos sem sufixo nominal
    // produtivo e fora das listas auditáveis anteriores
    const specific = [
      'Cultivo e tratativa alinhados com o cliente comercial.',
      'Tratativa e cultivo alinhados com a equipe comercial.',
      'Cultivos, tratativas e avanço alinhados com o cliente comercial.',
      'Chamado e mercadoria alinhados com o cliente comercial.',
      'Clientela e prospecto alinhados com a equipe comercial.',
      'Chamado, mercadoria, clientela e prospecto alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o cultivo e a tratativa comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // objeto único cercado de alinhamento e enumeração curta dos abstratos
    // seguem fallback; concreto único cercado também segue pelo limiar
    const generic = [
      'Alinhamento comercial com cliente sobre cultivo e próximos passos.',
      'Alinhamento comercial com cliente sobre tratativa e próximos passos.',
      'Alinhamento comercial com cliente sobre chamado e próximos passos.',
      'Alinhamento de cultivo e tratativa.',
      'Cultivo, tratativa, avanço e progresso com cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: PESSOA parceiro/comerciante/colaborador/cooperativa não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // parcer-/comerc-/colabor-/cooper- absorviam pessoa/organização nomeada
    // (parceiro, comerciante, colaborador, cooperativa) como se fosse só o
    // vocabulário genérico de parceria/comércio/colaboração/cooperação
    const specific = [
      'Parceiro e comerciante alinhados com o cliente comercial.',
      'Colaborador e cooperativa alinhados com a equipe comercial.',
      'Parceiras, comerciantes e avanço alinhados com o cliente comercial.',
      'Colaboradoras e cooperativas alinhadas com a equipe comercial.',
      'Parceiro, comerciante, colaborador e cooperativa alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o parceiro e a cooperativa comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // pessoa/organização única cercada de alinhamento segue fallback pelo
    // limiar residual, como os demais objetos nomeados
    const generic = [
      'Alinhamento comercial com cliente sobre parceiro e próximos passos.',
      'Alinhamento comercial com cliente sobre comerciante e próximos passos.',
      'Alinhamento comercial com cliente sobre colaborador e próximos passos.',
      'Alinhamento comercial com cliente sobre cooperativa e próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: COOPERADO cooperado/cooperada não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // cooper- absorvia cooperado/cooperada (quem nomeado) como se fosse só o
    // vocabulário genérico de cooperação, fora da lista auditável de pessoa
    const specific = [
      'Cooperado e cooperativa alinhados com o cliente comercial.',
      'Cooperada e parceiro alinhados com a equipe comercial.',
      'Cooperados, cooperadas e avanço alinhados com o cliente comercial.',
      'Cooperado, cooperada, colaborador e cooperativa alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o cooperado e a cooperativa comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // cooperado/cooperada único cercado de alinhamento segue fallback pelo
    // limiar residual, como as demais pessoas nomeadas
    const generic = [
      'Alinhamento comercial com cliente sobre cooperado e próximos passos.',
      'Alinhamento comercial com cliente sobre cooperada e próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: COOPERANTE cooperante/cooperativismo não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // cooper- absorvia cooperante (quem nomeado) e cooperativismo (tema
    // abstrato nomeado) como se fossem só o vocabulário genérico de cooperação
    const specific = [
      'Cooperante e cooperativa alinhados com o cliente comercial.',
      'Cooperantes, cooperado e avanço alinhados com o cliente comercial.',
      'Cooperativismo e cooperativa alinhados com o cliente comercial.',
      'Cooperante, cooperativismo, cooperado e cooperativa alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o cooperante e o cooperativismo comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // cooperante/cooperativismo único cercado de alinhamento — e enumeração
    // só de abstratos com cooperativismo — segue fallback pelo limiar residual
    const generic = [
      'Alinhamento comercial com cliente sobre cooperante e próximos passos.',
      'Alinhamento comercial com cliente sobre cooperativismo e próximos passos.',
      'Cooperativismo, avanço, progresso e cultivo alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: COOPERATIVISTA cooperativista não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // cooper- absorvia cooperativista (quem nomeado) como se fosse só o
    // vocabulário genérico de cooperação
    const specific = [
      'Cooperativista e cooperativa alinhados com o cliente comercial.',
      'Cooperativistas, cooperado e avanço alinhados com o cliente comercial.',
      'Cooperativista, cooperante e cooperativismo alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o cooperativista e a cooperativa comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // cooperativista único cercado de alinhamento segue fallback pelo limiar
    // residual, como as demais pessoas nomeadas
    const generic = [
      'Alinhamento comercial com cliente sobre cooperativista e próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NUCLEO retomada/expectativa/fortalecimento não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // núcleo genérico exato absorvia retomada/expectativa/fortalecimento
    // mesmo com âncora específica (cooperativa) na mesma frase
    const specific = [
      'Retomada e cooperativa alinhados com o cliente comercial.',
      'Expectativa e cooperativa alinhados com o cliente comercial.',
      'Fortalecimento e cooperativa alinhados com o cliente comercial.',
      'Retomadas, expectativas, fortalecimentos e cooperativa alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a retomada e a cooperativa comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // tema único cercado de alinhamento — e enumeração só de abstratos —
    // segue fallback pelo limiar residual
    const generic = [
      'Alinhamento comercial com cliente sobre retomada e próximos passos.',
      'Alinhamento comercial com cliente sobre expectativa e próximos passos.',
      'Alinhamento comercial com cliente sobre fortalecimento e próximos passos.',
      'Retomada, expectativa, fortalecimento e avanço alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ANCORA núcleo e âncora divididos entre resumo e ação não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    // núcleo num campo e âncora específica no outro: cada campo sozinho é
    // genérico pelo limiar, mas juntos nomeiam tema e quem — como na mesma
    // frase. Forma adjetiva do núcleo com âncora idem.
    const specific = [
      {
        executiveSummary: 'Retomada alinhada com o cliente comercial.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Retomar cooperativa com o cliente' },
        ],
      },
      {
        executiveSummary: 'Expectativa alinhada com o cliente comercial.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Retomar cooperativa com o cliente' },
        ],
      },
      {
        executiveSummary: 'Fortalecimento alinhado com o cliente comercial.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Retomar cooperativa com o cliente' },
        ],
      },
      {
        executiveSummary: 'Cooperativa alinhada com o cliente comercial.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Retomar retomada com o cliente' },
        ],
      },
      {
        executiveSummary: 'Cooperativa fortalecida e alinhada com o cliente comercial.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
        ],
      },
      {
        executiveSummary: 'Cooperado retomado e alinhado com o cliente comercial.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
        ],
      },
    ].map((variant) => ({ ...shell, ...variant }));
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // âncora abstrata, núcleo sem âncora e par cercado de alinhamento nos
    // dois campos seguem fallback
    const generic = [
      {
        executiveSummary: 'Retomada alinhada com o cliente comercial.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Retomar impacto com o cliente' },
        ],
      },
      {
        executiveSummary: 'Retomada alinhada com o cliente comercial.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
        ],
      },
      {
        executiveSummary: 'Alinhamento comercial com cliente sobre retomada e próximos passos.',
        actionItems: [
          {
            assignee: 'Equipe Comercial',
            description: 'Retomar cooperativa com o cliente comercial',
          },
        ],
      },
      {
        executiveSummary: 'Fortalecida e impacto alinhados com o cliente comercial.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
        ],
      },
    ].map((variant) => ({ ...shell, ...variant }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: RESPONSAVEL núcleo com âncora só no responsável não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    // núcleo no resumo/ação e quem nomeado só no responsável da ação: os
    // campos de texto sozinhos são genéricos, mas juntos nomeiam tema e
    // quem — como núcleo e âncora divididos entre resumo e descrição.
    const specific = [
      {
        executiveSummary: 'Retomada alinhada com o cliente comercial.',
        actionItems: [{ assignee: 'Cooperativa', description: 'Realizar follow-up pós-reunião' }],
      },
      {
        executiveSummary: 'Expectativa alinhada.',
        actionItems: [
          { assignee: 'Parceiro comercial', description: 'Realizar follow-up pós-reunião' },
        ],
      },
      {
        executiveSummary: 'Fortalecimento alinhado.',
        actionItems: [{ assignee: 'Comerciante', description: 'Realizar follow-up pós-reunião' }],
      },
      {
        executiveSummary: 'Conversa comercial com cliente.',
        actionItems: [{ assignee: 'Cooperados', description: 'Retomar retomada comercial' }],
      },
      {
        executiveSummary: 'Fortalecida e alinhada comercial.',
        actionItems: [{ assignee: 'Cooperativa', description: 'Realizar follow-up pós-reunião' }],
      },
      {
        executiveSummary: 'Retomada alinhada.',
        actionItems: [{ assignee: 'Maria Silva', description: 'Realizar follow-up pós-reunião' }],
      },
    ].map((variant) => ({ ...shell, ...variant }));
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // responsável genérico/abstrato, âncora sem núcleo, par cercado de
    // alinhamento e responsável longo cercado de genéricos seguem fallback
    const generic = [
      {
        executiveSummary: 'Retomada alinhada com o cliente comercial.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
        ],
      },
      {
        executiveSummary: 'Retomada alinhada.',
        actionItems: [
          { assignee: 'Impacto comercial', description: 'Realizar follow-up pós-reunião' },
        ],
      },
      {
        executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
        actionItems: [{ assignee: 'Cooperativa', description: 'Realizar follow-up pós-reunião' }],
      },
      {
        executiveSummary: 'Alinhamento comercial com cliente sobre retomada e próximos passos.',
        actionItems: [{ assignee: 'Cooperativa', description: 'Realizar follow-up pós-reunião' }],
      },
      {
        executiveSummary: 'Retomada alinhada.',
        actionItems: [
          {
            assignee: 'Equipe comercial de acompanhamento da cooperativa',
            description: 'Realizar follow-up pós-reunião',
          },
        ],
      },
    ].map((variant) => ({ ...shell, ...variant }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: SEM-ANCORA núcleo repetido em resumo e ação não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    // sem âncora em nenhum campo, o mesmo núcleo nomeado como tema do
    // resumo e da ação em frase curta é seleção de conteúdo da síntese
    // fina; cada campo sozinho segue genérico pelo limiar residual.
    const specific = [
      {
        executiveSummary: 'Retomada alinhada com o cliente comercial.',
        actionItems: [{ assignee: 'Equipe Comercial', description: 'Retomar retomada comercial' }],
      },
      {
        executiveSummary: 'Expectativa alinhada.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Retomar expectativa comercial' },
        ],
      },
      {
        executiveSummary: 'Fortalecimento alinhado.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Retomar fortalecimento comercial' },
        ],
      },
      {
        executiveSummary: 'Fortalecida e alinhada comercial.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Retomar fortalecimento comercial' },
        ],
      },
      {
        executiveSummary: 'Retomado e alinhado comercial.',
        actionItems: [{ assignee: 'Equipe Comercial', description: 'Retomar retomada comercial' }],
      },
    ].map((variant) => ({ ...shell, ...variant }));
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // núcleo num campo só, núcleos diferentes, par cercado de alinhamento
    // e núcleo com abstrato seguem fallback
    const generic = [
      {
        executiveSummary: 'Retomada alinhada com o cliente comercial.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
        ],
      },
      {
        executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
        actionItems: [{ assignee: 'Equipe Comercial', description: 'Retomar retomada comercial' }],
      },
      {
        executiveSummary: 'Retomada alinhada com o cliente comercial.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Retomar expectativa comercial' },
        ],
      },
      {
        executiveSummary: 'Alinhamento comercial com cliente sobre retomada e próximos passos.',
        actionItems: [
          {
            assignee: 'Equipe Comercial',
            description: 'Retomar retomada com o cliente comercial',
          },
        ],
      },
      {
        executiveSummary: 'Retomada e impacto alinhados comercial.',
        actionItems: [
          {
            assignee: 'Equipe Comercial',
            description: 'Retomar retomada e impacto comercial',
          },
        ],
      },
    ].map((variant) => ({ ...shell, ...variant }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: RADICAL-FORA pessoa absorvida por radical fora das listas não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // negoci-/apresent-/desenvolv-/program-/organiz-/avali-/planej-/mant-
    // absorviam quem nomeado (negociador, apresentador, desenvolvedor,
    // programador, organizador, avaliador, planejador, mantenedor) como se
    // fosse só o verbo genérico; colaboradores idem pelo plural
    const specific = [
      'Negociador e negociadora alinhados com o cliente comercial.',
      'Apresentadores, desenvolvedora e programador alinhados com o cliente comercial.',
      'Organizador, avaliadora e planejador alinhados com o cliente comercial.',
      'Mantenedores e colaboradores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o negociador e a desenvolvedora comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // pessoa única cercada de alinhamento segue fallback pelo limiar
    // residual, como as demais pessoas nomeadas
    const generic = ['Alinhamento comercial com cliente sobre negociador e próximos passos.'].map(
      (executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }),
    );
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: PAPEIS pessoa em -dor/-nte absorvida por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // prospec-/verific-/identific-/mape-/explor-/demonstr-/convers-/debat-
    // absorviam quem nomeado em -dor/-or (prospectador, verificador,
    // identificador, mapeador, explorador, demonstrador, conversador,
    // debatedor, revisor) como se fosse só o verbo genérico; demand-/
    // ofert-/negoci-/acompanh-/expect-/necess-/interag-/benefic-/trat-
    // idem em -nte (demandante, ofertante, negociante, acompanhante,
    // expectante, necessitante, interagente, beneficente, tratante)
    const specific = [
      'Prospectador, verificadora e identificadores alinhados com o cliente comercial.',
      'Mapeadora, explorador e demonstradores alinhados com o cliente comercial.',
      'Conversadora, debatedor e revisoras alinhados com o cliente comercial.',
      'Demandante, ofertante e negociantes alinhados com o cliente comercial.',
      'Acompanhante, expectante e necessitantes alinhados com o cliente comercial.',
      'Interagente, beneficente e tratantes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o prospectador e a acompanhante comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // papel único cercado de alinhamento e adjetivo em -nte (impactante,
    // marcante) seguem fallback: quem nomeado sozinho não vence o limiar
    // residual e adjetivo não é pessoa
    const generic = [
      'Alinhamento comercial com cliente sobre prospectador e próximos passos.',
      'Impactante e marcante alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DESAFIANTE desafiante/convergente como quem nomeado não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // desafi-/converg- absorviam quem nomeado (desafiante, desafiador,
    // convergente como pessoa/grupo) como se fosse só o verbo genérico
    const specific = [
      'Desafiante, desafiadora e convergentes alinhados com o cliente comercial.',
      'Desafiadores, desafiantes e convergente alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o desafiante e a convergente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento e convergente adjetivo isolado
    // seguem fallback pelo limiar residual
    const generic = [
      'Alinhamento comercial com cliente sobre desafiante e próximos passos.',
      'Visão convergente e impactante alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: PARTICIPANTE participante como quem nomeado não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // particip- absorvia quem nomeado (participante/participantes) como se
    // fosse só o verbo genérico de participação
    const specific = [
      'Participante, participantes e desafiante alinhados com o cliente comercial.',
      'Participantes, convergente e acompanhante alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o participante e a desafiante comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual
    const generic = [
      'Alinhamento comercial com cliente sobre participante e próximos passos.',
      'Participantes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // analis-/projet-/comerc-/desenvolv-/colabor-/produtiv-/evolu-/
    // melhor-/client-/avanc-/objetiv-/sincron-/relacion-/continu-
    // absorviam quem nomeado em -ista (analista, projetista,
    // comercialista, desenvolvimentista...) como se fosse só o verbo
    // genérico; só estrategista/futurista/progressista/expansionista/
    // oportunista/cooperativista estavam na lista auditável
    const specific = [
      'Analista, projetista e comercialistas alinhados com o cliente comercial.',
      'Desenvolvimentista, colaboracionista e produtivistas alinhados com o cliente comercial.',
      'Evolucionista, melhorista e clientelistas alinhados com o cliente comercial.',
      'Avancista, objetivista e sincronistas alinhados com o cliente comercial.',
      'Relacionista, continuista e analistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o analista e a projetista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual
    const generic = [
      'Alinhamento comercial com cliente sobre analista e próximos passos.',
      'Analistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES papel em -dor absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // alinh-/abord-/particip-/chamad-/demand-/solu-/servi-/
    // produt-/mercad-/retom-/compartilh-/potencial-/caminh-/expans-/
    // benefic-/impact-/discut-/compreend- absorviam quem nomeado em -dor
    // (alinhador, servidor, produtor, solucionador...) como se fosse só o
    // verbo genérico; as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Alinhador, abordador e chamadores alinhados com o cliente comercial.',
      'Participador, demandador e solucionadores alinhados com o cliente comercial.',
      'Solucionador, servidor e produtores alinhados com o cliente comercial.',
      'Mercador, retomador e compartilhadores alinhados com o cliente comercial.',
      'Potencializador, caminhador e expansores alinhados com o cliente comercial.',
      'Beneficiador, impactador e discutidores alinhados com o cliente comercial.',
      'Compreendedor, servidora e produtoras alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o servidor e a produtora comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual
    const generic = [
      'Alinhamento comercial com cliente sobre servidor e próximos passos.',
      'Servidores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // alinh-/abord-/relacion-/colabor-/compartilh-/solu-/retom-/discut-/
    // compreend-/convers-/debat-/explic-/analis-/explor-/mape-/verific-/
    // prospec-/qualific-/engaj-/agend- absorviam quem nomeado em -nte
    // (alinhante, solucionante, conversante...) como se fosse só o verbo
    // genérico; a lista auditável de papéis em -nte não os cobria
    const specific = [
      'Alinhante, abordante e relacionantes alinhados com o cliente comercial.',
      'Colaborante, compartilhante e solucionantes alinhados com o cliente comercial.',
      'Retomante, discutinte e compreendentes alinhados com o cliente comercial.',
      'Conversante, debatente e explicantes alinhados com o cliente comercial.',
      'Analisante, explorante e mapeantes alinhados com o cliente comercial.',
      'Verificante, prospectante e qualificantes alinhados com o cliente comercial.',
      'Engajante, agendante e alinhantes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o solucionante e a conversante comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado (impactante) segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre solucionante e próximos passos.',
      'Solucionantes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // relacion-/dialog-/avanc-/continu-/contat-/retorn-/iniciativ-/promov-/
    // conduz-/benefic-/acompanh-/envolv-/engaj- absorviam quem nomeada na
    // forma feminina (relacionadora, promotora, beneficiária, acompanhada...)
    // como se fosse só o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Relacionadora, dialogadora e avancadoras alinhadas com o cliente comercial.',
      'Continuadora, contatadora e retornadoras alinhadas com o cliente comercial.',
      'Iniciadora, promotora e conduzidoras alinhadas com o cliente comercial.',
      'Beneficiária, acompanhada e envolvidas alinhadas com o cliente comercial.',
      'Engajada, relacionada e beneficiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a beneficiária e a acompanhada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre beneficiária e próximos passos.',
      'Beneficiárias alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-2 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // dialog-/revis-/avali-/estrutur-/interac-/particip-/solu-/construtiv-/
    // mutu-/sinerg-/potencial-/alternativ-/perspectiv-/cresc-/efici-/
    // detalh-/resultad-/period- absorviam quem nomeado em -ista
    // (dialogista, avalista, solucionista, periodista...) como se fosse só
    // o verbo genérico; a lista auditável de papéis em -ista não os cobria
    const specific = [
      'Dialogista, revisionista e avalistas alinhados com o cliente comercial.',
      'Estruturalista, interacionista e participacionistas alinhados com o cliente comercial.',
      'Solucionista, construtivista e mutualistas alinhados com o cliente comercial.',
      'Sinergista, potencialista e alternativistas alinhados com o cliente comercial.',
      'Perspectivista, crescimentista e eficientistas alinhados com o cliente comercial.',
      'Detalhista, resultadista e periodistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o solucionista e a periodista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre solucionista e próximos passos.',
      'Solucionistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-2 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // prossegu-/reuni-/convers-/interac-/expect-/objetiv-/oportun-/
    // interess-/estrateg-/enriquec-/divers-/vari-/reciproc-/sinerg-/
    // cresc-/evolu-/efici-/resultad- absorviam quem nomeado em -dor/-or
    // (prosseguidor, reunidor, conversor, resultador...) como se fosse
    // só o verbo genérico; as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Prosseguidor, reunidor e conversores alinhados com o cliente comercial.',
      'Interator, expectador e objetivadores alinhados com o cliente comercial.',
      'Oportunizador, interessador e estrategizadores alinhados com o cliente comercial.',
      'Enriquecedor, diversificador e variadores alinhados com o cliente comercial.',
      'Reciprocador, sinergizador e crescedores alinhados com o cliente comercial.',
      'Evoluidor, eficientizador e resultadores alinhados com o cliente comercial.',
      'Resultador, reunidora e conversoras alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o resultador e a reunidora comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre resultador e próximos passos.',
      'Resultadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-2 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // esclarec-/identific-/levant-/planej-/organiz-/estrutur-/prepar-/
    // avanc-/prossegu-/continu-/sincron-/harmoniz-/aproxim-/aprofund-/
    // fortalec-/cultiv-/reagend-/contat- absorviam quem nomeado em -nte
    // (esclarecente, prosseguinte, sincronizante...) como se fosse só o
    // verbo genérico; a lista auditável de papéis em -nte não os cobria
    const specific = [
      'Esclarecente, identificante e levantantes alinhados com o cliente comercial.',
      'Planejante, organizante e estruturantes alinhados com o cliente comercial.',
      'Preparante, avancante e prosseguintes alinhados com o cliente comercial.',
      'Continuante, sincronizante e harmonizantes alinhados com o cliente comercial.',
      'Aproximante, aprofundante e fortalecentes alinhados com o cliente comercial.',
      'Cultivante, reagendante e contatantes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o prosseguinte e a sincronizante comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado (impactante) segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre prosseguinte e próximos passos.',
      'Prosseguintes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-2 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // qualific-/desafi-/prospec-/reuni-/conhec-/esclarec-/identific-/
    // organiz-/prepar-/sincron-/aproxim-/cultiv-/contat-/agend-/
    // reagend-/retorn-/demand-/compreend- absorviam quem nomeada na
    // forma feminina em -ada/-ida (qualificada, reunida, agendada...)
    // como se fosse só o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Qualificada, desafiada e prospectadas alinhadas com o cliente comercial.',
      'Reunida, conhecida e esclarecidas alinhadas com o cliente comercial.',
      'Identificada, organizada e preparadas alinhadas com o cliente comercial.',
      'Sincronizada, aproximada e cultivadas alinhadas com o cliente comercial.',
      'Contatada, agendada e reagendadas alinhadas com o cliente comercial.',
      'Retornada, demandada e compreendidas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a qualificada e a agendada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre qualificada e próximos passos.',
      'Qualificadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-3 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // alinh-/discut-/debat-/apresent-/explic-/analis-/explor-/mape-/
    // planej-/organiz-/prepar-/abord-/trat-/nivel-/aproxim-/cultiv-/
    // engaj-/particip- absorviam quem nomeado em -ista (alinhista,
    // mapeista, participista...) como se fosse só o verbo genérico; as
    // listas de papel em -ista não os cobriam
    const specific = [
      'Alinhista, discutista e debatistas alinhados com o cliente comercial.',
      'Apresentista, explicista e analisistas alinhados com o cliente comercial.',
      'Explorista, mapeista e planejistas alinhados com o cliente comercial.',
      'Organizista, preparista e abordistas alinhados com o cliente comercial.',
      'Tratista, nivelista e aproximistas alinhados com o cliente comercial.',
      'Cultivista, engajista e participistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o alinhista e o participista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre alinhista e próximos passos.',
      'Alinhistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-3 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // converg-/estreit-/encontr-/necess-/alternativ-/progress-/vantag-/
    // ocorr-/perspectiv-/conjunt-/mutu-/relevant-/principa-/futur-/
    // horizont-/important-/proveitos-/construtiv- absorviam quem nomeado
    // em -dor/-or (convergedor, progressor, conjuntor...) como se fosse
    // só o verbo genérico; as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Convergedor, estreitador e encontradores alinhados com o cliente comercial.',
      'Necessitador, alternativador e progressores alinhados com o cliente comercial.',
      'Vantajador, ocorredor e perspectivadores alinhados com o cliente comercial.',
      'Conjuntor, mutuador e relevantadores alinhados com o cliente comercial.',
      'Principador, futurador e horizontadores alinhados com o cliente comercial.',
      'Importantador, proveitosor e construtivadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a convergedora e os progressores comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre convergedor e próximos passos.',
      'Convergedores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-3 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // revis-/avali-/entend-/conhec-/nivel-/interac-/estreit-/reuni-/
    // encontr-/objetiv-/oportun-/retorn-/client-/estrateg-/principa-/
    // mutu-/realiz-/encaminh- absorviam quem nomeado em -nte
    // (revisante, nivelante, principiante...) como se fosse só o
    // verbo genérico; a lista auditável de papéis em -nte não os cobria
    const specific = [
      'Revisante, avaliante e entendentes alinhados com o cliente comercial.',
      'Conhecente, nivelante e interacionantes alinhados com o cliente comercial.',
      'Estreitante, reuninte e encontrantes alinhados com o cliente comercial.',
      'Objetivante, oportunizante e retornantes alinhados com o cliente comercial.',
      'Clientelante, estrategizante e principiantes alinhados com o cliente comercial.',
      'Mutuante, realizante e encaminhantes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a revisante e os nivelantes comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado (impactante) segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre revisante e próximos passos.',
      'Revisantes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-3 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // discut-/debat-/apresent-/demonstr-/explic-/revis-/avali-/analis-/
    // explor-/mape-/levant-/verific-/planej-/estrutur-/avanc-/prossegu-/
    // continu-/abord- absorviam quem nomeada na forma feminina em
    // -ada/-ida (discutida, apresentada, planejada...) como se fosse só o
    // verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Discutida, debatida e apresentadas alinhadas com o cliente comercial.',
      'Demonstrada, explicada e revisadas alinhadas com o cliente comercial.',
      'Avaliada, analisada e exploradas alinhadas com o cliente comercial.',
      'Mapeada, levantada e verificadas alinhadas com o cliente comercial.',
      'Planejada, estruturada e avançadas alinhadas com o cliente comercial.',
      'Prosseguida, continuada e abordadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a discutida e a planejada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre discutida e próximos passos.',
      'Discutidas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-4 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // demonstr-/esclarec-/identific-/levant-/entend-/compreend-/conhec-/
    // verific-/estrutur-/prossegu-/harmoniz-/prospec-/qualific-/aprofund-/
    // fortalec-/estreit-/envolv-/reuni- absorviam quem nomeado em -ista
    // (demonstrista, verificista, reunista...) como se fosse só o verbo
    // genérico; as listas de papel em -ista não os cobriam
    const specific = [
      'Demonstrista, esclarecista e identificistas alinhados com o cliente comercial.',
      'Levantista, entendista e compreendistas alinhados com o cliente comercial.',
      'Conhecista, verificista e estruturistas alinhados com o cliente comercial.',
      'Prosseguista, harmonizista e prospectistas alinhados com o cliente comercial.',
      'Qualificista, aprofundista e fortalecistas alinhados com o cliente comercial.',
      'Estreitista, envolvista e reunistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o demonstrista e o reunista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre demonstrista e próximos passos.',
      'Demonstristas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-4 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // interag-/envolv-/parcer-/client-/frutifer-/satisfator-/
    // possibilidad-/produtiv-/proxim-/period-/moment-/iniciativ-/
    // promov-/revis-/entend-/debat-/converg-/conhec- absorviam quem
    // nomeado em -dor/-or (interagidor, satisfator, promovedor...) como
    // se fosse só o verbo genérico; as bases em ROLE_DOR_BASES não os
    // cobriam
    const specific = [
      'Interagidor, envolvador e parceradores alinhados com o cliente comercial.',
      'Clientelador, frutiferador e satisfatores alinhados com o cliente comercial.',
      'Possibilidador, produtivador e proximadores alinhados com o cliente comercial.',
      'Periodizador, momentador e iniciativadores alinhados com o cliente comercial.',
      'Promovedor, revisador e entendidores alinhados com o cliente comercial.',
      'Debatidor, convergidor e conhecidores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a interagidora e os satisfatores comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre interagidor e próximos passos.',
      'Interagidores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-4 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // envolv-/parcer-/frutifer-/produtiv-/proxim-/period-/moment-/
    // iniciativ-/promov-/interess-/servi-/mercad-/enriquec-/construtiv-/
    // relevant-/divers-/important-/conjunt- absorviam quem nomeado em
    // -nte (envolvante, promovente, conjuntante...) como se fosse só o
    // verbo genérico; a lista auditável de papéis em -nte não os cobria
    const specific = [
      'Envolvante, parcerante e frutiferantes alinhados com o cliente comercial.',
      'Produtivante, proximante e periodizantes alinhados com o cliente comercial.',
      'Momentante, iniciativante e promoventes alinhados com o cliente comercial.',
      'Interessente, servinte e mercadantes alinhados com o cliente comercial.',
      'Enriquecente, construtivante e relevantantes alinhados com o cliente comercial.',
      'Diversificante, importantante e conjuntantes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a envolvante e os conjuntantes comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado (impactante) segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre envolvante e próximos passos.',
      'Envolvantes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-4 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // dialog-/trat-/conduz-/solu-/necess-/objetiv-/oportun-/servi-/
    // mercad-/enriquec-/divers-/mant-/marc-/remarc-/encaminh-/defin-/
    // program-/detalh- absorviam quem nomeada na forma feminina em
    // -ada/-ida (dialogada, conduzida, encaminhada...) como se fosse
    // só o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Dialogada, tratada e conduzidas alinhadas com o cliente comercial.',
      'Solucionada, necessitada e objetivadas alinhadas com o cliente comercial.',
      'Oportunizada, servida e mercadas alinhadas com o cliente comercial.',
      'Enriquecida, diversificada e mantidas alinhadas com o cliente comercial.',
      'Marcada, remarcada e encaminhadas alinhadas com o cliente comercial.',
      'Definida, programada e detalhadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a dialogada e a encaminhada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre dialogada e próximos passos.',
      'Dialogadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-5 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // converg-/interag-/parcer-/necess-/expect-/desafi-/demand-/interess-/
    // servi-/mercad-/negoci-/acompanh-/retom-/agend-/contat-/retorn-/
    // frutifer-/enriquec- absorviam quem nomeado em -ista (convergista,
    // interagista, parcerista...) como se fosse só o verbo genérico; as
    // listas de papel em -ista não os cobriam
    const specific = [
      'Convergista, interagista e parceristas alinhados com o cliente comercial.',
      'Necessista, expectista e desafistas alinhados com o cliente comercial.',
      'Demandista, interessista e servistas alinhados com o cliente comercial.',
      'Mercadista, negocista e acompanhistas alinhados com o cliente comercial.',
      'Retomista, agendista e contatistas alinhados com o cliente comercial.',
      'Retornista, frutiferista e enriquecistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o convergista e o interagista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre convergista e próximos passos.',
      'Convergistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-5 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // qualific-/cenario/efici-/discut-/debat-/dialog-/apresent-/demonstr-/
    // explic-/avali-/analis-/explor-/identific-/compreend-/verific-/
    // sincron-/converg-/prospec- absorviam quem nomeado em -dor/-or
    // (qualificator, cenariador, eficienciador...) como se fosse só o verbo
    // genérico; as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Qualificator, cenariador e eficienciadores alinhados com o cliente comercial.',
      'Discutador, debatador e dialogores alinhados com o cliente comercial.',
      'Apresentor, demonstror e explicatores alinhados com o cliente comercial.',
      'Avaliator, analisor e exploratores alinhados com o cliente comercial.',
      'Identificator, compreendidor e verificatores alinhados com o cliente comercial.',
      'Sincronador, convergador e prospectores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o qualificator e o cenariador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre qualificator e próximos passos.',
      'Qualificatores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-5 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // otimiz-/esclarec-/debat-/discut-/proveitos-/reciproc-/sinerg-/
    // potencial-/alternativ-/horizont-/futur-/perspectiv-/cresc-/expans-/
    // desenvolv-/evolu-/progress-/melhor- absorviam quem nomeado em
    // -nte (otimizante, esclarecante, melhorante...) como se fosse só o
    // verbo genérico; a lista auditável de papéis em -nte não os cobria
    const specific = [
      'Otimizante, esclarecante e debatantes alinhados com o cliente comercial.',
      'Discutante, proveitosante e reciprocantes alinhados com o cliente comercial.',
      'Sinergizante, potencializante e alternativantes alinhados com o cliente comercial.',
      'Horizontante, futurante e perspectivantes alinhados com o cliente comercial.',
      'Crescimentante, expansionante e desenvolvimentantes alinhados com o cliente comercial.',
      'Evolutente, progressante e melhorantes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a otimizante e os melhorantes comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado (impactante) segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre otimizante e próximos passos.',
      'Otimizantes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-5 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // harmoniz-/interag-/aprofund-/estreit-/encontr-/ofert-/negoci-/sinerg-/
    // potencial-/alternativ-/horizont-/futur-/perspectiv-/expans-/
    // desenvolv-/evolu-/melhor-/otimiz- absorviam quem nomeada na forma
    // feminina em -ada/-ida (harmonizada, interagida, negociada...) como se
    // fosse só o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Harmonizada, interagida e aprofundadas alinhadas com o cliente comercial.',
      'Estreitada, encontrada e ofertadas alinhadas com o cliente comercial.',
      'Negociada, sinergizada e potencializadas alinhadas com o cliente comercial.',
      'Alternativada, horizontada e futuradas alinhadas com o cliente comercial.',
      'Perspectivada, expansionada e desenvolvidas alinhadas com o cliente comercial.',
      'Evoluida, melhorada e otimizadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a harmonizada e a negociada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre harmonizada e próximos passos.',
      'Harmonizadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-6 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // encontr-/ofert-/horizont-/otimiz-/convers-/proveitos-/satisfator-/
    // relevant-/important-/conjunt-/reciproc-/compartilh-/possibilidad-/
    // iniciativ-/caminh-/benefic-/vantag-/impact- absorviam quem nomeado
    // em -ista (encontrista, ofertista, horizontista...) como se fosse só o
    // verbo genérico; as listas de papel em -ista não os cobriam
    const specific = [
      'Encontrista, ofertista e horizontistas alinhados com o cliente comercial.',
      'Otimizista, conversista e proveitosistas alinhados com o cliente comercial.',
      'Satisfatorista, relevantista e importantistas alinhados com o cliente comercial.',
      'Conjuntista, reciprocista e compartilhistas alinhados com o cliente comercial.',
      'Possibilidadista, iniciativista e caminhistas alinhados com o cliente comercial.',
      'Beneficista, vantagista e impactistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o encontrista e o ofertista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre encontrista e próximos passos.',
      'Encontristas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-6 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // ofert-/sinerg-/potencial-/alternativ-/horizont-/futur-/perspectiv-/
    // expans-/desenvolv-/evolu-/progress-/melhor-/otimiz-/harmoniz-/
    // interag-/aprofund-/estreit-/encontr- absorviam quem nomeado em
    // -dor/-or (ofertor, sinergiador, potencialor...) como se fosse só o
    // verbo genérico; as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Ofertor, sinergiador e potencialores alinhados com o cliente comercial.',
      'Alternativor, horizontor e futurores alinhados com o cliente comercial.',
      'Perspectivor, expansionador e desenvolvadores alinhados com o cliente comercial.',
      'Evoluador, progressador e melhorores alinhados com o cliente comercial.',
      'Otimizor, harmoniador e interagadores alinhados com o cliente comercial.',
      'Aprofundor, estreitor e encontrores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o ofertor e o sinergiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre ofertor e próximos passos.',
      'Ofertores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-6 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // cenario/efici-/satisfator-/divers-/chamad-/possibilidad-/resultad-/
    // projet-/period-/detalh-/program-/defin-/remarc-/mant-/ocorr-/
    // conduz-/vantag-/benefic- absorviam quem nomeado em -nte
    // (cenariante, eficienciante, satisfatorante...) como se fosse só o
    // verbo genérico; a lista auditável de papéis em -nte não os cobria
    const specific = [
      'Cenariante, eficienciante e satisfatorantes alinhados com o cliente comercial.',
      'Diversante, chamadante e possibilidadantes alinhados com o cliente comercial.',
      'Resultadante, projetante e periodantes alinhados com o cliente comercial.',
      'Detalhante, programante e definentes alinhados com o cliente comercial.',
      'Remarcante, mantente e ocorrentes alinhados com o cliente comercial.',
      'Conduzente, vantagante e beneficantes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a cenariante e os satisfatorantes comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado (impactante) segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre cenariante e próximos passos.',
      'Cenariantes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-6 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // cenario/satisfator-/divers-/possibilidad-/resultad-/projet-/period-/
    // ocorr-/vantag-/convers-/proveitos-/relevant-/important-/conjunt-/
    // reciproc-/compartilh-/iniciativ-/caminh- absorviam quem
    // nomeada na forma feminina em -ada/-ida (cenariada, satisfatorada,
    // diversada...) como se fosse só o verbo genérico; as listas de papel
    // não as cobriam
    const specific = [
      'Cenariada, satisfatorada e diversadas alinhadas com o cliente comercial.',
      'Possibilidadada, resultadada e projetadas alinhadas com o cliente comercial.',
      'Periodada, ocorrida e vantagadas alinhadas com o cliente comercial.',
      'Conversada, proveitosada e relevantadas alinhadas com o cliente comercial.',
      'Importantada, conjuntada e reciprocadas alinhadas com o cliente comercial.',
      'Compartilhada, iniciativada e caminhadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a cenariada e a satisfatorada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre cenariada e próximos passos.',
      'Cenariadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-7 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // chamad-/defin-/remarc-/mant-/ocorr-/conduz-/program-/divers-/efici-/
    // realiz-/promov-/proxim-/moment-/principa-/mutu-/vari-/cenario-/
    // produt- absorviam quem nomeado em -ista (chamadista, definista,
    // remarcista...) como se fosse só o verbo genérico; as listas de papel
    // em -ista não os cobriam
    const specific = [
      'Chamadista, definista e remarcistas alinhados com o cliente comercial.',
      'Mantista, ocorrista e conduzistas alinhados com o cliente comercial.',
      'Programista, diversista e eficiencistas alinhados com o cliente comercial.',
      'Realizista, promovista e proximistas alinhados com o cliente comercial.',
      'Momentista, principalista e mutuistas alinhados com o cliente comercial.',
      'Variista, cenarioista e produtistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o chamadista e o definista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre chamadista e próximos passos.',
      'Chamadistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-7 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // chamad-/defin-/remarc-/mant-/ocorr-/conduz-/program-/divers-/efici-/
    // realiz-/promov-/proxim-/moment-/principa-/mutu-/vari-/cenario-/
    // produt- absorviam quem nomeado em -dor/-or (chamadador, definor,
    // remarcor...) como se fosse só o verbo genérico; as bases em
    // ROLE_DOR_BASES não os cobriam
    const specific = [
      'Chamadador, definor e remarcores alinhados com o cliente comercial.',
      'Mantedor, ocorror e conduzores alinhados com o cliente comercial.',
      'Programor, diversador e eficienciores alinhados com o cliente comercial.',
      'Realizor, promovador e proximores alinhados com o cliente comercial.',
      'Momentor, principalor e mutuores alinhados com o cliente comercial.',
      'Varior, cenarior e produtadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o chamadador e o definor comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre chamadador e próximos passos.',
      'Chamadadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-7 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // chamad-/defin-/remarc-/mant-/ocorr-/conduz-/program-/divers-/efici-/
    // realiz-/promov-/proxim-/moment-/principa-/mutu-/vari-/cenario-/
    // produt- absorviam quem nomeado em -nte (chamadente, definante,
    // remarcente...) como se fosse só o verbo genérico; a lista auditável
    // de papéis em -nte não os cobria
    const specific = [
      'Chamadente, definante e remarcentes alinhados com o cliente comercial.',
      'Mantante, ocorrante e conduzantes alinhados com o cliente comercial.',
      'Programente, diversente e eficiencentes alinhados com o cliente comercial.',
      'Realizente, promovante e proximentes alinhados com o cliente comercial.',
      'Momentente, principalante e mutuentes alinhados com o cliente comercial.',
      'Variante, cenarioante e produtantes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o chamadente e o definante comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado (impactante) segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre chamadente e próximos passos.',
      'Chamadentes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-7 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // chamad-/realiz-/promov-/proxim-/moment-/principa-/mutu-/vari-/
    // cenario-/produt-/efici-/entend-/nivel-/converg-/particip-/
    // colabor-/comerc-/impact- absorviam quem nomeada na forma feminina
    // em -ada/-ida (chamadada, realizida, promovida...) como se fosse só
    // o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Chamadada, realizida e promovidas alinhadas com o cliente comercial.',
      'Proximada, momentada e principaladas alinhadas com o cliente comercial.',
      'Mutuada, variada e cenarioadas alinhadas com o cliente comercial.',
      'Produtada, eficienciada e entendidas alinhadas com o cliente comercial.',
      'Nivelada, convergida e participadas alinhadas com o cliente comercial.',
      'Colaborada, comerciada e impactadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a chamadada e a realizida comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre chamadada e próximos passos.',
      'Chamadadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-8 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // colabor-/comerc-/cooper-/client-/reagend-/encaminh-/marc-/revis-/
    // desenvolv-/expans-/cresc-/evolu-/solu-/servi-/negoci-/desafi-/
    // reuni-/interac- absorviam quem nomeado em -ista (colaborista,
    // comercista, cooperista...) como se fosse só o verbo genérico; as
    // listas de papel em -ista não os cobriam
    const specific = [
      'Colaborista, comercista e cooperistas alinhados com o cliente comercial.',
      'Clientista, reagendista e encaminhistas alinhados com o cliente comercial.',
      'Marcista, revisista e desenvolvistas alinhados com o cliente comercial.',
      'Expansista, crescista e evoluistas alinhados com o cliente comercial.',
      'Soluista, serviista e negociistas alinhados com o cliente comercial.',
      'Desafiista, reuniista e interacistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o colaborista e o comercista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre colaborista e próximos passos.',
      'Colaboristas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-8 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // colabor-/comerc-/cooper-/client-/reagend-/encaminh-/marc-/revis-/
    // desenvolv-/expans-/cresc-/evolu-/solu-/servi-/negoci-/desafi-/
    // reuni-/interac- absorviam quem nomeado em -dor/-or (colaboror,
    // comerciador, cooperor...) como se fosse só o verbo genérico; as
    // bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Colaboror, comerciador e cooperores alinhados com o cliente comercial.',
      'Clientador, reagendor e encaminhores alinhados com o cliente comercial.',
      'Marcor, revisidor e desenvolvores alinhados com o cliente comercial.',
      'Expansador, crescor e evoluores alinhados com o cliente comercial.',
      'Soluor, servior e negociores alinhados com o cliente comercial.',
      'Desafior, reunior e interacores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o colaboror e o comerciador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre colaboror e próximos passos.',
      'Colaborores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-8 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // colabor-/comerc-/cooper-/client-/reagend-/encaminh-/marc-/revis-/
    // desenvolv-/expans-/cresc-/evolu-/solu-/servi-/negoci-/desafi-/
    // reuni-/interac- absorviam quem nomeado em -nte (colaborente,
    // comercante, cooperente...) como se fosse só o verbo genérico; a
    // lista auditável de papéis em -nte não os cobria
    const specific = [
      'Colaborente, comercante e cooperentes alinhados com o cliente comercial.',
      'Clientante, reagendente e encaminhentes alinhados com o cliente comercial.',
      'Marcente, revisente e desenvolvantes alinhados com o cliente comercial.',
      'Expansante, crescante e evoluentes alinhados com o cliente comercial.',
      'Soluente, serviente e negocientes alinhados com o cliente comercial.',
      'Desafiente, reuniente e interacantes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o colaborente e o comercante comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado (impactante) segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre colaborente e próximos passos.',
      'Colaborentes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-8 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // client-/expans-/cresc-/solu-/servi-/desafi-/reuni-/interac-/
    // estrateg-/frutifer-/construtiv-/sinerg-/potencial-/progress-/
    // parcer-/expect-/produtiv-/principi- absorviam quem nomeada na forma
    // feminina em -ada/-ida (clientada, expansada, crescida...) como se
    // fosse só o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Clientada, expansada e crescidas alinhadas com o cliente comercial.',
      'Soluida, serviida e desafiidas alinhadas com o cliente comercial.',
      'Reuniida, interacada e estrategiadas alinhadas com o cliente comercial.',
      'Frutiferada, construtivada e sinergiadas alinhadas com o cliente comercial.',
      'Potencialada, progressada e parceradas alinhadas com o cliente comercial.',
      'Expectada, produtivada e principiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a clientada e a expansada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre clientada e próximos passos.',
      'Clientadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-9 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // client-/expans-/cresc-/solu-/servi-/desafi-/reuni-/interac-/
    // estrateg-/frutifer-/construtiv-/sinerg-/potencial-/progress-/
    // parcer-/expect-/produtiv-/principa- absorviam quem nomeado em -ista
    // (clientiista, expansiista, cresciista...) como se fosse só o verbo
    // genérico; as listas de papel em -ista não os cobriam
    const specific = [
      'Clientiista, expansiista e cresciistas alinhados com o cliente comercial.',
      'Soluiista, servicista e desaficistas alinhados com o cliente comercial.',
      'Reuniciista, interaciista e estrategiistas alinhados com o cliente comercial.',
      'Frutiferiista, construtiviista e sinergiistas alinhados com o cliente comercial.',
      'Potencialiista, progressiista e parceriistas alinhados com o cliente comercial.',
      'Expectiista, produtiviista e principaiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o clientiista e o expansiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre clientiista e próximos passos.',
      'Clientiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-9 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // client-/expans-/cresc-/solu-/servi-/desafi-/reuni-/interac-/
    // estrateg-/frutifer-/construtiv-/sinerg-/potencial-/progress-/
    // parcer-/expect-/produtiv-/principa- absorviam quem nomeado em
    // -dor/-or (clientior, expansior, crescior...) como se fosse só o verbo
    // genérico; as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Clientior, expansior e cresciores alinhados com o cliente comercial.',
      'Soluidor, servicidor e desaficidores alinhados com o cliente comercial.',
      'Reuniciador, interacior e estrategiores alinhados com o cliente comercial.',
      'Frutiferor, construtivor e sinergiores alinhados com o cliente comercial.',
      'Potencialiador, progressior e parcerores alinhados com o cliente comercial.',
      'Expector, produtivor e principaiores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o clientior e o expansior comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre clientior e próximos passos.',
      'Clientiores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-9 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // client-/expans-/cresc-/solu-/servi-/desafi-/reuni-/interac-/
    // estrateg-/frutifer-/construtiv-/sinerg-/potencial-/progress-/
    // parcer-/expect-/produtiv-/principa- absorviam quem nomeado em -nte
    // (clientiente, expansiente, cresciente...) como se fosse só o verbo
    // genérico; a lista auditável de papéis em -nte não os cobria
    const specific = [
      'Clientiente, expansiente e crescientes alinhados com o cliente comercial.',
      'Soluiente, serviciente e desaficientes alinhados com o cliente comercial.',
      'Reuniiente, interaciente e estrategientes alinhados com o cliente comercial.',
      'Frutiferente, construtivente e sinergientes alinhados com o cliente comercial.',
      'Potencialente, progressente e parcerentes alinhados com o cliente comercial.',
      'Expectente, produtivente e principaentes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o clientiente e o expansiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado (impactante) segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre clientiente e próximos passos.',
      'Clientientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-9 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // alinh-/convers-/discut-/debat-/dialog-/apresent-/demonstr-/explic-/
    // esclarec-/revis-/avali-/analis-/explor-/identific-/mape-/levant-/
    // entend-/compreend- absorviam quem nomeada na forma feminina em
    // -iada (alinhiada, conversiada, discutiada...) como se fosse só o
    // verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Alinhiada, conversiada e discutiadas alinhadas com o cliente comercial.',
      'Debatiada, dialogiada e apresentiadas alinhadas com o cliente comercial.',
      'Demonstriada, expliciada e esclareciadas alinhadas com o cliente comercial.',
      'Revisiada, avaliiada e analisiadas alinhadas com o cliente comercial.',
      'Exploriada, identificiada e mapeiadas alinhadas com o cliente comercial.',
      'Levantiada, entendiada e compreendiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a alinhiada e a conversiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre alinhiada e próximos passos.',
      'Alinhiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-10 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // alinh-/convers-/discut-/debat-/dialog-/apresent-/demonstr-/explic-/
    // esclarec-/revis-/avali-/analis-/explor-/identific-/mape-/levant-/
    // entend-/compreend- absorviam quem nomeado em -ista (alinhiista,
    // conversiista, discutiista...) como se fosse só o verbo genérico; as
    // listas de papel em -ista não os cobriam
    const specific = [
      'Alinhiista, conversiista e discutiistas alinhados com o cliente comercial.',
      'Debatiista, dialogiista e apresentiistas alinhados com o cliente comercial.',
      'Demonstriista, expliciista e esclareciistas alinhados com o cliente comercial.',
      'Revisiista, avaliiista e analisiistas alinhados com o cliente comercial.',
      'Exploriista, identificiista e mapeiistas alinhados com o cliente comercial.',
      'Levantiista, entendiista e compreendiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o alinhiista e o conversiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre alinhiista e próximos passos.',
      'Alinhiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-10 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // alinh-/convers-/discut-/debat-/dialog-/apresent-/demonstr-/explic-/
    // esclarec-/revis-/avali-/analis-/explor-/identific-/mape-/levant-/
    // entend-/compreend- absorviam quem nomeado em -dor/-or (alinhior,
    // conversior, discutiador...) como se fosse só o verbo genérico; as
    // bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Alinhior, conversior e discutiadores alinhados com o cliente comercial.',
      'Debatiador, dialogior e apresentiores alinhados com o cliente comercial.',
      'Demonstrior, explicior e esclareciadores alinhados com o cliente comercial.',
      'Revisior, avaliiador e analisiores alinhados com o cliente comercial.',
      'Explorior, identificiador e mapeiores alinhados com o cliente comercial.',
      'Levantiador, entendiador e compreendiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o alinhior e o conversior comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre alinhior e próximos passos.',
      'Alinhiores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-10 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // alinh-/convers-/discut-/debat-/dialog-/apresent-/demonstr-/explic-/
    // esclarec-/revis-/avali-/analis-/explor-/identific-/mape-/levant-/
    // entend-/compreend- absorviam quem nomeado em -nte (alinhiente,
    // conversiente, discutiente...) como se fosse só o verbo genérico; as
    // listas de papel em -nte não os cobriam
    const specific = [
      'Alinhiente, conversiente e discutientes alinhados com o cliente comercial.',
      'Debatiente, dialogiente e apresentientes alinhados com o cliente comercial.',
      'Demonstriente, expliciente e esclarecientes alinhados com o cliente comercial.',
      'Revisiente, avaliiente e analisientes alinhados com o cliente comercial.',
      'Exploriente, identificiente e mapeientes alinhados com o cliente comercial.',
      'Levantiente, entendiente e compreendientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o alinhiente e o conversiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre alinhiente e próximos passos.',
      'Alinhientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-10 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // conhec-/verific-/planej-/organiz-/estrutur-/prepar-/avanc-/
    // prossegu-/continu-/abord-/trat-/sincron-/nivel-/harmoniz-/
    // converg-/aproxim-/interag-/prospec- absorviam quem nomeada na forma
    // feminina em -iada (conheciada, verificiada, planejiada...) como se
    // fosse só o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Conheciada, verificiada e planejiadas alinhadas com o cliente comercial.',
      'Organiziada, estruturiada e prepariadas alinhadas com o cliente comercial.',
      'Avanciada, prosseguiada e continuiadas alinhadas com o cliente comercial.',
      'Abordiada, tratiada e sincroniadas alinhadas com o cliente comercial.',
      'Niveliada, harmoniziada e convergiadas alinhadas com o cliente comercial.',
      'Aproximiada, interagiada e prospeciadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a conheciada e a verificiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre conheciada e próximos passos.',
      'Conheciadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-11 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // conhec-/verific-/planej-/organiz-/estrutur-/prepar-/avanc-/
    // prossegu-/continu-/abord-/trat-/sincron-/nivel-/harmoniz-/
    // converg-/aproxim-/interag-/prospec- absorviam quem nomeado em -ista
    // (conheciista, verificiista, planejiista...) como se fosse só o verbo
    // genérico; as listas de papel em -ista não os cobriam
    const specific = [
      'Conheciista, verificiista e planejiistas alinhados com o cliente comercial.',
      'Organiziista, estruturiista e prepariistas alinhados com o cliente comercial.',
      'Avanciista, prosseguiista e continuiistas alinhados com o cliente comercial.',
      'Abordiista, tratiista e sincroniistas alinhados com o cliente comercial.',
      'Niveliista, harmoniziista e convergiistas alinhados com o cliente comercial.',
      'Aproximiista, interagiista e prospeciistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o conheciista e o verificiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre conheciista e próximos passos.',
      'Conheciistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-11 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // conhec-/verific-/planej-/organiz-/estrutur-/prepar-/avanc-/
    // prossegu-/continu-/abord-/trat-/sincron-/nivel-/harmoniz-/
    // converg-/aproxim-/interag-/prospec- absorviam quem nomeado em
    // -dor/-or (conhecior, verificiador, planejiador...) como se fosse só
    // o verbo genérico; as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Conhecior, verificiador e planejiadores alinhados com o cliente comercial.',
      'Organiziador, estruturior e prepariores alinhados com o cliente comercial.',
      'Avanciador, prosseguior e continuiadores alinhados com o cliente comercial.',
      'Abordior, tratiador e sincroniadores alinhados com o cliente comercial.',
      'Niveliador, harmoniziador e convergiadores alinhados com o cliente comercial.',
      'Aproximiador, interagiador e prospeciadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o conhecior e o verificiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre conhecior e próximos passos.',
      'Conheciores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-11 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // conhec-/verific-/planej-/organiz-/estrutur-/prepar-/avanc-/
    // prossegu-/continu-/abord-/trat-/sincron-/nivel-/harmoniz-/
    // converg-/aproxim-/interag-/prospec- absorviam quem nomeado em
    // -nte (conheciente, verificiente, planejiente...) como se fosse só
    // o verbo genérico; as listas de papel em -nte não os cobriam
    const specific = [
      'Conheciente, verificiente e planejientes alinhados com o cliente comercial.',
      'Organiziente, estruturiente e preparientes alinhados com o cliente comercial.',
      'Avanciente, prosseguiente e continuientes alinhados com o cliente comercial.',
      'Abordiente, tratiente e sincronientes alinhados com o cliente comercial.',
      'Niveliente, harmoniziente e convergientes alinhados com o cliente comercial.',
      'Aproximiente, interagiente e prospecientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o conheciente e o verificiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre conheciente e próximos passos.',
      'Conhecientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-11 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // qualific-/aprofund-/fortalec-/estreit-/cultiv-/engaj-/envolv-/
    // particip-/reuni-/encontr-/chamad-/relacion-/parcer-/necess-/
    // expect-/objetiv-/oportun-/desafi- absorviam quem nomeada na forma
    // feminina em -iada (qualificiada, aprofundiada, fortaleciada...)
    // como se fosse só o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Qualificiada, aprofundiada e fortaleciadas alinhadas com o cliente comercial.',
      'Estreitiada, cultiviada e engajiadas alinhadas com o cliente comercial.',
      'Envolviada, participiada e reuniadas alinhadas com o cliente comercial.',
      'Encontriada, chamadiada e relacioniadas alinhadas com o cliente comercial.',
      'Parceriada, necessiada e expectiadas alinhadas com o cliente comercial.',
      'Objetiviada, oportuniada e desafiiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a qualificiada e a aprofundiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre qualificiada e próximos passos.',
      'Qualificiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-12 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // qualific-/aprofund-/fortalec-/estreit-/cultiv-/engaj-/envolv-/
    // particip-/encontr-/chamad-/relacion-/necess-/objetiv-/oportun-/
    // desafi- absorviam quem nomeado em -ista (qualificiista,
    // aprofundiista, fortaleciista...) como se fosse só o verbo genérico;
    // as listas de papel em -ista não os cobriam
    const specific = [
      'Qualificiista, aprofundiista e fortaleciistas alinhados com o cliente comercial.',
      'Estreitiista, cultiviista e engajiistas alinhados com o cliente comercial.',
      'Envolviista, participiista e encontriistas alinhados com o cliente comercial.',
      'Chamadiista, relacioniista e necessiistas alinhados com o cliente comercial.',
      'Objetiviista, oportuniista e desafiiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o qualificiista e o aprofundiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre qualificiista e próximos passos.',
      'Qualificiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-12 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // qualific-/aprofund-/fortalec-/estreit-/cultiv-/engaj-/envolv-/
    // particip-/reuni-/encontr-/chamad-/relacion-/parcer-/necess-/
    // expect-/objetiv-/oportun-/desafi- absorviam quem nomeado em
    // -dor/-or (qualificiador, aprofundiador, fortalecior...) como se
    // fosse só o verbo genérico; as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Qualificiador, aprofundiador e fortaleciores alinhados com o cliente comercial.',
      'Estreitiador, cultiviador e engajiadores alinhados com o cliente comercial.',
      'Envolviador, participiador e reuniadores alinhados com o cliente comercial.',
      'Encontriador, chamadiador e relacioniadores alinhados com o cliente comercial.',
      'Parceriador, necessiador e expectiadores alinhados com o cliente comercial.',
      'Objetiviador, oportuniador e desafiiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o qualificiador e o aprofundiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre qualificiador e próximos passos.',
      'Qualificiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-12 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // qualific-/aprofund-/fortalec-/estreit-/cultiv-/engaj-/envolv-/
    // particip-/reuni-/encontr-/chamad-/relacion-/parcer-/necess-/
    // expect-/objetiv-/oportun-/desafi- absorviam quem nomeado em
    // -nte (qualificiente, aprofundiente, fortaleciente...) como se
    // fosse só o verbo genérico; as listas de papel em -nte não os
    // cobriam (reuniente já estava coberto)
    const specific = [
      'Qualificiente, aprofundiente e fortalecientes alinhados com o cliente comercial.',
      'Estreitiente, cultiviente e engajientes alinhados com o cliente comercial.',
      'Envolviente, participiente e reunientes alinhados com o cliente comercial.',
      'Encontriente, chamadiente e relacionientes alinhados com o cliente comercial.',
      'Parceriente, necessiente e expectientes alinhados com o cliente comercial.',
      'Objetiviente, oportuniente e desafiientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o qualificiente e o aprofundiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre qualificiente e próximos passos.',
      'Qualificientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-12 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // demand-/interess-/solu-/servi-/produt-/ofert-/mercad-/negoci-/
    // colabor-/cooper-/acompanh-/retom-/reagend-/agend-/contat-/
    // retorn-/client-/proveitos- absorviam quem nomeada na forma
    // feminina em -iada (demandiada, interessiada, soluiada...) como se
    // fosse só o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Demandiada, interessiada e soluiadas alinhadas com o cliente comercial.',
      'Serviiada, produtiada e ofertiadas alinhadas com o cliente comercial.',
      'Mercadiada, negociiada e colaboriadas alinhadas com o cliente comercial.',
      'Cooperiada, acompanhiada e retomiadas alinhadas com o cliente comercial.',
      'Reagendiada, agendiada e contatiadas alinhadas com o cliente comercial.',
      'Retorniada, clientiada e proveitosiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a demandiada e a interessiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre demandiada e próximos passos.',
      'Demandiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-13 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // demand-/interess-/servi-/produt-/ofert-/mercad-/negoci-/colabor-/
    // cooper-/acompanh-/retom-/reagend-/agend-/contat-/retorn-/
    // proveitos- absorviam quem nomeado em -ista (demandiista,
    // interessiista, serviiista...) como se fosse só o verbo genérico;
    // as listas de papel em -ista não os cobriam (soluiista/clientiista
    // já estavam cobertos)
    const specific = [
      'Demandiista, interessiista e serviiistas alinhados com o cliente comercial.',
      'Produtiista, ofertiista e mercadiistas alinhados com o cliente comercial.',
      'Negociiista, colaboriista e cooperiistas alinhados com o cliente comercial.',
      'Acompanhiista, retomiista e reagendiistas alinhados com o cliente comercial.',
      'Agendiista, contatiista e retorniistas alinhados com o cliente comercial.',
      'Proveitosiista, soluiista e clientiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o demandiista e o interessiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre demandiista e próximos passos.',
      'Demandiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-13 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // demand-/interess-/solu-/servi-/produt-/ofert-/mercad-/negoci-/
    // colabor-/cooper-/acompanh-/retom-/reagend-/agend-/contat-/retorn-/
    // client-/proveitos- absorviam quem nomeado em -dor/-or (demandiador,
    // interessiador, soluidor...) como se fosse só o verbo genérico; as
    // bases em ROLE_DOR_BASES não cobriam os demais
    const specific = [
      'Demandiador, interessiador e soluidores alinhados com o cliente comercial.',
      'Servicidor, produtiador e ofertiadores alinhados com o cliente comercial.',
      'Mercadiador, negociiador e colaboriadores alinhados com o cliente comercial.',
      'Cooperiador, acompanhiador e retomiadores alinhados com o cliente comercial.',
      'Reagendiador, agendiador e contatiadores alinhados com o cliente comercial.',
      'Retorniador, proveitosiador e clientiores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o demandiador e o interessiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre demandiador e próximos passos.',
      'Demandiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-13 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // demand-/interess-/solu-/servi-/produt-/ofert-/mercad-/negoci-/
    // colabor-/cooper-/acompanh-/retom-/reagend-/agend-/contat-/retorn-/
    // client-/proveitos- absorviam quem nomeado em -nte (demandiente,
    // interessiente, soluiente...) como se fosse só o verbo genérico; as
    // listas de papel em -nte não cobriam os demais
    const specific = [
      'Demandiente, interessiente e soluientes alinhados com o cliente comercial.',
      'Serviente, produtiente e ofertientes alinhados com o cliente comercial.',
      'Mercadiente, negociente e colaborientes alinhados com o cliente comercial.',
      'Cooperiente, acompanhiente e retomientes alinhados com o cliente comercial.',
      'Reagendiente, agendiente e contatientes alinhados com o cliente comercial.',
      'Retorniente, proveitosiente e clientientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o demandiente e o interessiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre demandiente e próximos passos.',
      'Demandientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-13 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // frutifer-/enriquec-/construtiv-/produtiv-/satisfator-/relevant-/
    // principa-/divers-/vari-/important-/conjunt-/mutu-/reciproc-/
    // compartilh-/potencial-/possibilidad-/alternativ-/cenario-
    // absorviam quem nomeada na forma feminina em -iada (frutiferiada,
    // enriqueciada, construtiviada...) como se fosse só o verbo
    // genérico; as listas de papel não as cobriam
    const specific = [
      'Frutiferiada, enriqueciada e construtiviadas alinhadas com o cliente comercial.',
      'Produtiviada, satisfatoriada e relevantiadas alinhadas com o cliente comercial.',
      'Principaiada, diversiada e variiadas alinhadas com o cliente comercial.',
      'Importantiada, conjuntiada e mutuiadas alinhadas com o cliente comercial.',
      'Reciprociada, compartilhiada e potencialiadas alinhadas com o cliente comercial.',
      'Possibilidadiada, alternativiada e cenarioiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a frutiferiada e a enriqueciada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre frutiferiada e próximos passos.',
      'Frutiferiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-14 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // frutifer-/enriquec-/construtiv-/produtiv-/satisfator-/relevant-/
    // principa-/divers-/vari-/important-/conjunt-/mutu-/reciproc-/
    // compartilh-/potencial-/possibilidad-/alternativ-/cenario-
    // absorviam quem nomeado em -ista (frutiferiista, enriqueciista,
    // construtiviista...) como se fosse só o verbo genérico; as listas
    // de papel em -ista não cobriam os demais
    // (frutiferiista/construtiviista/produtiviista/principaiista/
    // potencialiista já estavam cobertos)
    const specific = [
      'Frutiferiista, enriqueciista e construtiviistas alinhados com o cliente comercial.',
      'Produtiviista, satisfatoriista e relevantiistas alinhados com o cliente comercial.',
      'Principaiista, diversiista e variiistas alinhados com o cliente comercial.',
      'Importantiista, conjuntiista e mutuiistas alinhados com o cliente comercial.',
      'Reciprociista, compartilhiista e potencialiistas alinhados com o cliente comercial.',
      'Possibilidadiista, alternativiista e cenarioiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o enriqueciista e o satisfatoriista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre enriqueciista e próximos passos.',
      'Enriqueciistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-14 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // frutifer-/enriquec-/construtiv-/produtiv-/satisfator-/relevant-/
    // principa-/divers-/vari-/important-/conjunt-/mutu-/reciproc-/
    // compartilh-/potencial-/possibilidad-/alternativ-/cenario-
    // absorviam quem nomeado em -dor/-or (frutiferiador, enriqueciador,
    // construtiviador...) como se fosse só o verbo genérico; as bases em
    // ROLE_DOR_BASES não cobriam os demais (potencialiador já estava
    // coberto)
    const specific = [
      'Frutiferiador, enriqueciador e construtiviadores alinhados com o cliente comercial.',
      'Produtiviador, satisfatoriador e relevantiadores alinhados com o cliente comercial.',
      'Principaiador, diversiador e variiadores alinhados com o cliente comercial.',
      'Importantiador, conjuntiador e mutuiadores alinhados com o cliente comercial.',
      'Reciprociador, compartilhiador e potencialiadores alinhados com o cliente comercial.',
      'Possibilidadiador, alternativiador e cenarioiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o enriqueciador e o satisfatoriador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre enriqueciador e próximos passos.',
      'Enriqueciadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-14 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // frutifer-/enriquec-/construtiv-/produtiv-/satisfator-/relevant-/
    // principa-/divers-/vari-/important-/conjunt-/mutu-/reciproc-/
    // compartilh-/potencial-/possibilidad-/alternativ-/cenario-
    // absorviam quem nomeado em -nte (frutiferiente, enriqueciente,
    // construtiviente...) como se fosse só o verbo genérico; as listas
    // de papel em -nte não os cobriam
    const specific = [
      'Frutiferiente, enriqueciente e construtivientes alinhados com o cliente comercial.',
      'Produtiviente, satisfatoriente e relevantientes alinhados com o cliente comercial.',
      'Principaiente, diversiente e variientes alinhados com o cliente comercial.',
      'Importantiente, conjuntiente e mutuientes alinhados com o cliente comercial.',
      'Reciprociente, compartilhiente e potencialientes alinhados com o cliente comercial.',
      'Possibilidadiente, alternativiente e cenarioientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o enriqueciente e o satisfatoriente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre enriqueciente e próximos passos.',
      'Enriquecientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-14 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // caminh-/horizont-/futur-/perspectiv-/cresc-/expans-/desenvolv-/
    // evolu-/progress-/melhor-/vantag-/impact-/iniciativ-/realiz-/
    // conduz-/promov-/ocorr-/mant- absorviam quem nomeada na forma
    // feminina em -iada (caminhiada, horizontiada, futuriada...) como se
    // fosse só o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Caminhiada, horizontiada e futuriadas alinhadas com o cliente comercial.',
      'Perspectiviada, cresciada e expansiadas alinhadas com o cliente comercial.',
      'Desenvolviada, evoluiada e progressiadas alinhadas com o cliente comercial.',
      'Melhoriada, vantagiada e impactiadas alinhadas com o cliente comercial.',
      'Iniciativiada, realiziada e conduziadas alinhadas com o cliente comercial.',
      'Promoviada, ocorriada e mantiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a caminhiada e a horizontiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre caminhiada e próximos passos.',
      'Caminhiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-15 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // caminh-/horizont-/futur-/perspectiv-/desenvolv-/evolu-/melhor-/
    // vantag-/impact-/iniciativ-/realiz-/conduz-/promov-/ocorr-/mant-
    // absorviam quem nomeado em -ista (caminhiista, horizontiista,
    // futuriista...) como se fosse só o verbo genérico; as listas de papel
    // em -ista não os cobriam (cresciista/expansiista/progressiista já
    // estavam cobertos e entram só na matriz)
    const specific = [
      'Caminhiista, horizontiista e futuriistas alinhados com o cliente comercial.',
      'Perspectiviista, cresciista e expansiistas alinhados com o cliente comercial.',
      'Desenvolviista, evoluiista e progressiistas alinhados com o cliente comercial.',
      'Melhoriista, vantagiista e impactiistas alinhados com o cliente comercial.',
      'Iniciativiista, realiziista e conduziistas alinhados com o cliente comercial.',
      'Promoviista, ocorriista e mantiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o caminhiista e o horizontiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre caminhiista e próximos passos.',
      'Caminhiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-15 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // caminh-/horizont-/futur-/perspectiv-/cresc-/expans-/desenvolv-/
    // evolu-/progress-/melhor-/vantag-/impact-/iniciativ-/realiz-/
    // conduz-/promov-/ocorr-/mant- absorviam quem nomeado em -dor/-or
    // (caminhiador, horizontiador, futuriador...) como se fosse só o verbo
    // genérico; as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Caminhiador, horizontiador e futuriadores alinhados com o cliente comercial.',
      'Perspectiviador, cresciador e expansiadores alinhados com o cliente comercial.',
      'Desenvolviador, evoluiador e progressiadores alinhados com o cliente comercial.',
      'Melhoriador, vantagiador e impactiadores alinhados com o cliente comercial.',
      'Iniciativiador, realiziador e conduziadores alinhados com o cliente comercial.',
      'Promoviador, ocorriador e mantiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o caminhiador e o horizontiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre caminhiador e próximos passos.',
      'Caminhiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-15 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // caminh-/horizont-/futur-/perspectiv-/desenvolv-/evolu-/progress-/
    // melhor-/vantag-/impact-/iniciativ-/realiz-/conduz-/promov-/ocorr-/
    // mant- absorviam quem nomeado em -nte (caminhiente, horizontiente,
    // futuriente...) como se fosse só o verbo genérico; as listas de papel
    // em -nte não os cobriam (cresciente/expansiente já estavam cobertos e
    // entram só na matriz)
    const specific = [
      'Caminhiente, horizontiente e futurientes alinhados com o cliente comercial.',
      'Perspectiviente, cresciente e expansientes alinhados com o cliente comercial.',
      'Desenvolviente, evoluiente e progressientes alinhados com o cliente comercial.',
      'Melhoriente, vantagiente e impactientes alinhados com o cliente comercial.',
      'Iniciativiente, realiziente e conduzientes alinhados com o cliente comercial.',
      'Promoviente, ocorriente e mantientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o caminhiente e o horizontiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre caminhiente e próximos passos.',
      'Caminhientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-15 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // marc-/remarc-/encaminh-/defin-/program-/detalh-/resultad-/projet-/
    // period-/moment-/interac-/sincron-/interag-/otimiz-/sinerg-/proxim-/
    // alinh-/convers- absorviam quem nomeada na forma feminina em -iada
    // (marciada, remarciada, encaminhiada...) como se fosse só o verbo
    // genérico; as listas de papel não as cobriam
    const specific = [
      'Marciada, remarciada e encaminhiadas alinhadas com o cliente comercial.',
      'Definiada, programiada e detalhiadas alinhadas com o cliente comercial.',
      'Resultadiada, projetiada e periodiadas alinhadas com o cliente comercial.',
      'Momentiada, interaciada e sincroniziadas alinhadas com o cliente comercial.',
      'Interagiiada, otimiziiada e sinergiiadas alinhadas com o cliente comercial.',
      'Proximiiada, alinhiiada e conversiiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a marciada e a remarciada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre marciada e próximos passos.',
      'Marciadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-16 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // marc-/remarc-/encaminh-/defin-/program-/detalh-/resultad-/projet-/
    // period-/moment-/sincron-/interag-/otimiz-/sinerg-/proxim-/alinh-/
    // convers- absorviam quem nomeado em -ista (marciista, remarciista,
    // encaminhiista...) como se fosse só o verbo genérico; as listas de
    // papel em -ista não os cobriam (interaciista já estava coberto e
    // entra só na matriz)
    const specific = [
      'Marciista, remarciista e encaminhiistas alinhados com o cliente comercial.',
      'Definiista, programiista e detalhiistas alinhados com o cliente comercial.',
      'Resultadiista, projetiista e periodiistas alinhados com o cliente comercial.',
      'Momentiista, interaciista e sincroniziistas alinhados com o cliente comercial.',
      'Interagiiista, otimiziiista e sinergiiistas alinhados com o cliente comercial.',
      'Proximiiista, alinhiiista e conversiiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o marciista e o remarciista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre marciista e próximos passos.',
      'Marciistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-16 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // marc-/remarc-/encaminh-/defin-/program-/detalh-/resultad-/projet-/
    // period-/moment-/interac-/sincron-/interag-/otimiz-/sinerg-/proxim-/
    // alinh-/convers- absorviam quem nomeado em -dor/-or (marciador,
    // remarciador, encaminhiador...) como se fosse só o verbo genérico;
    // as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Marciador, remarciador e encaminhiadores alinhados com o cliente comercial.',
      'Definiador, programiador e detalhiadores alinhados com o cliente comercial.',
      'Resultadiador, projetiador e periodiadores alinhados com o cliente comercial.',
      'Momentiador, interaciador e sincroniziadores alinhados com o cliente comercial.',
      'Interagiiador, otimiziiador e sinergiiadores alinhados com o cliente comercial.',
      'Proximiiador, alinhiiador e conversiiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o marciador e o remarciador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre marciador e próximos passos.',
      'Marciadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-16 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // marc-/remarc-/encaminh-/defin-/program-/detalh-/resultad-/projet-/
    // period-/moment-/interac-/sincron-/interag-/otimiz-/sinerg-/proxim-/
    // alinh-/convers- absorviam quem nomeado em -nte (marciente,
    // remarciente, encaminhiente...) como se fosse só o verbo genérico;
    // as listas de papel em -nte não os cobriam
    const specific = [
      'Marciente, remarciente e encaminhientes alinhados com o cliente comercial.',
      'Definiente, programiente e detalhientes alinhados com o cliente comercial.',
      'Resultadiente, projetiente e periodientes alinhados com o cliente comercial.',
      'Momentiente, interaciente e sincronizientes alinhados com o cliente comercial.',
      'Interagiente, otimiziente e sinergientes alinhados com o cliente comercial.',
      'Proximiente, alinhiente e conversientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o marciente e o remarciente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre marciente e próximos passos.',
      'Marcientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-16 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // discut-/debat-/dialog-/apresent-/demonstr-/explic-/esclarec-/revis-/
    // avali-/analis-/explor-/identific-/mape-/levant-/entend-/compreend-/
    // conhec-/verific- absorviam quem nomeada na forma feminina em -iiada
    // (discutiiada, debatiiada, dialogiiada...) como se fosse só o verbo
    // genérico; as listas de papel não as cobriam
    const specific = [
      'Discutiiada, debatiiada e dialogiiadas alinhadas com o cliente comercial.',
      'Apresentiiada, demonstriiada e expliciiadas alinhadas com o cliente comercial.',
      'Esclareciiada, revisiiada e avaliiiadas alinhadas com o cliente comercial.',
      'Analisiiada, exploriiada e identificiiadas alinhadas com o cliente comercial.',
      'Mapeiiada, levantiiada e entendiiadas alinhadas com o cliente comercial.',
      'Compreendiiada, conheciiada e verificiiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a discutiiada e a debatiiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre discutiiada e próximos passos.',
      'Discutiiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-17 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // discut-/debat-/dialog-/apresent-/demonstr-/explic-/esclarec-/revis-/
    // avali-/analis-/explor-/identific-/mape-/levant-/entend-/compreend-/
    // conhec-/verific- absorviam quem nomeado em -iista (discutiiista,
    // debatiiista, dialogiiista...) como se fosse só o verbo genérico; as
    // listas de papel em -ista não os cobriam
    const specific = [
      'Discutiiista, debatiiista e dialogiiistas alinhados com o cliente comercial.',
      'Apresentiiista, demonstriiista e expliciiistas alinhados com o cliente comercial.',
      'Esclareciiista, revisiiista e avaliiiistas alinhados com o cliente comercial.',
      'Analisiiista, exploriiista e identificiiistas alinhados com o cliente comercial.',
      'Mapeiiista, levantiiista e entendiiistas alinhados com o cliente comercial.',
      'Compreendiiista, conheciiista e verificiiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o discutiiista e o debatiiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre discutiiista e próximos passos.',
      'Discutiiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-17 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // discut-/debat-/dialog-/apresent-/demonstr-/explic-/esclarec-/revis-/
    // avali-/analis-/explor-/identific-/mape-/levant-/entend-/compreend-/
    // conhec-/verific- absorviam quem nomeado em -iiador (discutiiador,
    // debatiiador, dialogiiador...) como se fosse só o verbo genérico; as
    // bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Discutiiador, debatiiador e dialogiiadores alinhados com o cliente comercial.',
      'Apresentiiador, demonstriiador e expliciiadores alinhados com o cliente comercial.',
      'Esclareciiador, revisiiador e avaliiiadores alinhados com o cliente comercial.',
      'Analisiiador, exploriiador e identificiiadores alinhados com o cliente comercial.',
      'Mapeiiador, levantiiador e entendiiadores alinhados com o cliente comercial.',
      'Compreendiiador, conheciiador e verificiiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o discutiiador e o debatiiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre discutiiador e próximos passos.',
      'Discutiiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-17 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // discut-/debat-/dialog-/apresent-/demonstr-/explic-/esclarec-/revis-/
    // avali-/analis-/explor-/identific-/mape-/levant-/entend-/compreend-/
    // conhec-/verific- absorviam quem nomeado em -iiente (discutiiente,
    // debatiiente, dialogiiente...) como se fosse só o verbo genérico; as
    // listas de papel em -nte não os cobriam
    const specific = [
      'Discutiiente, debatiiente e dialogiientes alinhados com o cliente comercial.',
      'Apresentiiente, demonstriiente e expliciientes alinhados com o cliente comercial.',
      'Esclareciiente, revisiiente e avaliiientes alinhados com o cliente comercial.',
      'Analisiiente, exploriiente e identificiientes alinhados com o cliente comercial.',
      'Mapeiiente, levantiiente e entendiientes alinhados com o cliente comercial.',
      'Compreendiiente, conheciiente e verificiientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o discutiiente e o debatiiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre discutiiente e próximos passos.',
      'Discutiientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-17 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // planej-/organiz-/estrutur-/prepar-/avanc-/prossegu-/continu-/abord-/
    // trat-/sincron-/nivel-/harmoniz-/converg-/aproxim-/interac-/prospec-/
    // qualific-/aprofund- absorviam quem nomeada na forma feminina em -iiada
    // (planejiiada, organiziiada, estruturiiada...) como se fosse só o verbo
    // genérico; as listas de papel não as cobriam
    const specific = [
      'Planejiiada, organiziiada e estruturiiadas alinhadas com o cliente comercial.',
      'Prepariiada, avanciiada e prosseguiiadas alinhadas com o cliente comercial.',
      'Continuiiada, abordiiada e tratiiadas alinhadas com o cliente comercial.',
      'Sincroniiada, niveliiada e harmoniziiadas alinhadas com o cliente comercial.',
      'Convergiiada, aproximiiada e interaciiadas alinhadas com o cliente comercial.',
      'Prospeciiada, qualificiiada e aprofundiiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a planejiiada e a organiziiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre planejiiada e próximos passos.',
      'Planejiiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-18 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // planej-/organiz-/estrutur-/prepar-/avanc-/prossegu-/continu-/abord-/
    // trat-/sincron-/nivel-/harmoniz-/converg-/aproxim-/interac-/prospec-/
    // qualific-/aprofund- absorviam quem nomeado em -iiista (planejiiista,
    // organiziiista, estruturiiista...) como se fosse só o verbo genérico;
    // as listas de papel em -ista não os cobriam
    const specific = [
      'Planejiiista, organiziiista e estruturiiistas alinhados com o cliente comercial.',
      'Prepariiista, avanciiista e prosseguiiistas alinhados com o cliente comercial.',
      'Continuiiista, abordiiista e tratiiistas alinhados com o cliente comercial.',
      'Sincroniiista, niveliiista e harmoniziiistas alinhados com o cliente comercial.',
      'Convergiiista, aproximiiista e interaciiistas alinhados com o cliente comercial.',
      'Prospeciiista, qualificiiista e aprofundiiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o planejiiista e o organiziiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre planejiiista e próximos passos.',
      'Planejiiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-18 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // planej-/organiz-/estrutur-/prepar-/avanc-/prossegu-/continu-/abord-/
    // trat-/sincron-/nivel-/harmoniz-/converg-/aproxim-/interac-/prospec-/
    // qualific-/aprofund- absorviam quem nomeado em -iiador (planejiiador,
    // organiziiador, estruturiiador...) como se fosse só o verbo genérico;
    // as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Planejiiador, organiziiador e estruturiiadores alinhados com o cliente comercial.',
      'Prepariiador, avanciiador e prosseguiiadores alinhados com o cliente comercial.',
      'Continuiiador, abordiiador e tratiiadores alinhados com o cliente comercial.',
      'Sincroniiador, niveliiador e harmoniziiadores alinhados com o cliente comercial.',
      'Convergiiador, aproximiiador e interaciiadores alinhados com o cliente comercial.',
      'Prospeciiador, qualificiiador e aprofundiiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o planejiiador e o organiziiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre planejiiador e próximos passos.',
      'Planejiiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-18 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // planej-/organiz-/estrutur-/prepar-/avanc-/prossegu-/continu-/abord-/
    // trat-/sincron-/nivel-/harmoniz-/converg-/aproxim-/interac-/prospec-/
    // qualific-/aprofund- absorviam quem nomeado em -iiente (planejiiente,
    // organiziiente, estruturiiente...) como se fosse só o verbo genérico;
    // as listas de papel em -nte não os cobriam
    const specific = [
      'Planejiiente, organiziiente e estruturiientes alinhados com o cliente comercial.',
      'Prepariiente, avanciiiente e prosseguiientes alinhados com o cliente comercial.',
      'Continuiiente, abordiiente e tratiientes alinhados com o cliente comercial.',
      'Sincroniiente, niveliiiente e harmoniziientes alinhados com o cliente comercial.',
      'Convergiiente, aproximiiente e interaciientes alinhados com o cliente comercial.',
      'Prospeciiente, qualificiiente e aprofundiientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o planejiiente e o organiziiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre planejiiente e próximos passos.',
      'Planejiientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-18 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // fortalec-/estreit-/cultiv-/engaj-/envolv-/particip-/reuni-/encontr-/
    // chamad-/relacion-/parcer-/necess-/expect-/objetiv-/oportun-/desafi-/
    // demand-/interess- absorviam quem nomeada na forma feminina em -iiada
    // (fortaleciiada, estreitiiada, cultiviiada...) como se fosse só o verbo
    // genérico; as listas de papel não as cobriam
    const specific = [
      'Fortaleciiada, estreitiiada e cultiviiadas alinhadas com o cliente comercial.',
      'Engajiiada, envolviiada e participiiadas alinhadas com o cliente comercial.',
      'Reuniiiada, encontriiada e chamadiiadas alinhadas com o cliente comercial.',
      'Relacioniiada, parceriiada e necessiiadas alinhadas com o cliente comercial.',
      'Expectiiada, objetiviiada e oportuniiadas alinhadas com o cliente comercial.',
      'Desafiiiada, demandiiada e interessiiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a fortaleciiada e a estreitiiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre fortaleciiada e próximos passos.',
      'Fortaleciiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-19 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // fortalec-/estreit-/cultiv-/engaj-/envolv-/particip-/reuni-/encontr-/
    // chamad-/relacion-/parcer-/necess-/expect-/objetiv-/oportun-/desafi-/
    // demand-/interess- absorviam quem nomeado em -iiista
    // (fortaleciiista, estreitiiista, cultiviiista...) como se fosse só o
    // verbo genérico; as listas de papel em -ista não os cobriam
    const specific = [
      'Fortaleciiista, estreitiiista e cultiviiistas alinhados com o cliente comercial.',
      'Engajiiista, envolviiista e participiiistas alinhados com o cliente comercial.',
      'Reuniiiista, encontriiista e chamadiiistas alinhados com o cliente comercial.',
      'Relacioniiista, parceriiista e necessiiistas alinhados com o cliente comercial.',
      'Expectiiista, objetiviiista e oportuniiistas alinhados com o cliente comercial.',
      'Desafiiiista, demandiiista e interessiiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o fortaleciiista e o estreitiiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre fortaleciiista e próximos passos.',
      'Fortaleciiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-19 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // fortalec-/estreit-/cultiv-/engaj-/envolv-/particip-/reuni-/encontr-/
    // chamad-/relacion-/parcer-/necess-/expect-/objetiv-/oportun-/desafi-/
    // demand-/interess- absorviam quem nomeado em -iiador
    // (fortaleciiador, estreitiiador, cultiviiador...) como se fosse só o
    // verbo genérico; as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Fortaleciiador, estreitiiador e cultiviiadores alinhados com o cliente comercial.',
      'Engajiiador, envolviiador e participiiadores alinhados com o cliente comercial.',
      'Reuniiiador, encontriiador e chamadiiadores alinhados com o cliente comercial.',
      'Relacioniiador, parceriiador e necessiiadores alinhados com o cliente comercial.',
      'Expectiiador, objetiviiador e oportuniiadores alinhados com o cliente comercial.',
      'Desafiiiador, demandiiador e interessiiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o fortaleciiador e o estreitiiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre fortaleciiador e próximos passos.',
      'Fortaleciiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-19 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // fortalec-/estreit-/cultiv-/engaj-/envolv-/particip-/reuni-/encontr-/
    // chamad-/relacion-/parcer-/necess-/expect-/objetiv-/oportun-/desafi-/
    // demand-/interess- absorviam quem nomeado em -iiente
    // (fortaleciiente, estreitiiente, cultiviiente...) como se fosse só o
    // verbo genérico; as listas de papel em -nte não os cobriam
    const specific = [
      'Fortaleciiente, estreitiiente e cultiviientes alinhados com o cliente comercial.',
      'Engajiiente, envolviiente e participiientes alinhados com o cliente comercial.',
      'Reuniiiiente, encontriiente e chamadiientes alinhados com o cliente comercial.',
      'Relacioniiente, parceriiente e necessiientes alinhados com o cliente comercial.',
      'Expectiiente, objetiviiente e oportuniientes alinhados com o cliente comercial.',
      'Desafiiiiente, demandiiente e interessiientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o fortaleciiente e o estreitiiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre fortaleciiente e próximos passos.',
      'Fortaleciientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-19 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // solu-/servi-/produt-/ofert-/mercad-/negoci-/colabor-/cooper-/
    // acompanh-/retom-/reagend-/agend-/contat-/retorn-/client-/comerc-/
    // estrateg-/proveitos- absorviam quem nomeada na forma feminina em
    // -iiada (soluiiada, serviiiada, produtiiada...) como se fosse só o
    // verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Soluiiada, serviiiada e produtiiadas alinhadas com o cliente comercial.',
      'Ofertiiada, mercadiiada e negociiiadas alinhadas com o cliente comercial.',
      'Colaboriiada, cooperiiada e acompanhiiadas alinhadas com o cliente comercial.',
      'Retomiiada, reagendiiada e agendiiadas alinhadas com o cliente comercial.',
      'Contatiiada, retorniiada e clientiiadas alinhadas com o cliente comercial.',
      'Comerciiada, estrategiiada e proveitosiiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a soluiiada e a serviiiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre soluiiada e próximos passos.',
      'Soluiiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-20 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // solu-/servi-/produt-/ofert-/mercad-/negoci-/colabor-/cooper-/
    // acompanh-/retom-/reagend-/agend-/contat-/retorn-/client-/comerc-/
    // estrateg-/proveitos- absorviam quem nomeado em -iiista
    // (soluiiista, serviiiista, produtiiista...) como se fosse só o
    // verbo genérico; as listas de papel em -ista não os cobriam
    const specific = [
      'Soluiiista, serviiiista e produtiiistas alinhados com o cliente comercial.',
      'Ofertiiista, mercadiiista e negociiiistas alinhados com o cliente comercial.',
      'Colaboriiista, cooperiiista e acompanhiiistas alinhados com o cliente comercial.',
      'Retomiiista, reagendiiista e agendiiistas alinhados com o cliente comercial.',
      'Contatiiista, retorniiista e clientiiistas alinhados com o cliente comercial.',
      'Comerciiista, estrategiiista e proveitosiiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o soluiiista e o serviiiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre soluiiista e próximos passos.',
      'Soluiiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-20 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // solu-/servi-/produt-/ofert-/mercad-/negoci-/colabor-/cooper-/
    // acompanh-/retom-/reagend-/agend-/contat-/retorn-/client-/comerc-/
    // estrateg-/proveitos- absorviam quem nomeado em -iiador
    // (soluiiador, serviiiador, produtiiador...) como se fosse só o
    // verbo genérico; as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Soluiiador, serviiiador e produtiiadores alinhados com o cliente comercial.',
      'Ofertiiador, mercadiiador e negociiiadores alinhados com o cliente comercial.',
      'Colaboriiador, cooperiiador e acompanhiiadores alinhados com o cliente comercial.',
      'Retomiiador, reagendiiador e agendiiadores alinhados com o cliente comercial.',
      'Contatiiador, retorniiador e clientiiadores alinhados com o cliente comercial.',
      'Comerciiador, estrategiiador e proveitosiiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o soluiiador e o serviiiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre soluiiador e próximos passos.',
      'Soluiiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-20 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // solu-/servi-/produt-/ofert-/mercad-/negoci-/colabor-/cooper-/
    // acompanh-/retom-/reagend-/agend-/contat-/retorn-/client-/comerc-/
    // estrateg-/proveitos- absorviam quem nomeado em -iiente
    // (soluiiente, serviiiiente, produtiiente...) como se fosse só o
    // verbo genérico; as listas de papel em -nte não os cobriam
    const specific = [
      'Soluiiente, serviiiiente e produtiientes alinhados com o cliente comercial.',
      'Ofertiiente, mercadiiente e negociiiientes alinhados com o cliente comercial.',
      'Colaboriiente, cooperiiente e acompanhiientes alinhados com o cliente comercial.',
      'Retomiiente, reagendiiente e agendiientes alinhados com o cliente comercial.',
      'Contatiiente, retorniiente e clientiientes alinhados com o cliente comercial.',
      'Comerciiente, estrategiiente e proveitosiientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o soluiiente e o serviiiiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre soluiiente e próximos passos.',
      'Soluiientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-20 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // frutifer-/enriquec-/construtiv-/produtiv-/satisfator-/relevant-/
    // principa-/divers-/vari-/important-/conjunt-/mutu-/reciproc-/
    // compartilh-/potencial-/possibilidad-/alternativ-/cenario- absorviam
    // quem nomeada na forma feminina em -iiada (frutiferiiada,
    // enriqueciiada, construtiviiada...) como se fosse só o verbo
    // genérico; as listas de papel não as cobriam
    const specific = [
      'Frutiferiiada, enriqueciiada e construtiviiadas alinhadas com o cliente comercial.',
      'Produtiviiada, satisfatoriiada e relevantiiadas alinhadas com o cliente comercial.',
      'Principaiiada, diversiiada e variiiadas alinhadas com o cliente comercial.',
      'Importantiiada, conjuntiiada e mutuiiadas alinhadas com o cliente comercial.',
      'Reciprociiada, compartilhiiada e potencialiiadas alinhadas com o cliente comercial.',
      'Possibilidadiiada, alternativiiada e cenarioiiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a frutiferiiada e a enriqueciiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre frutiferiiada e próximos passos.',
      'Frutiferiiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-21 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // frutifer-/enriquec-/construtiv-/produtiv-/satisfator-/relevant-/
    // principa-/divers-/vari-/important-/conjunt-/mutu-/reciproc-/
    // compartilh-/potencial-/possibilidad-/alternativ-/cenario- absorviam
    // quem nomeado em -iiista (frutiferiiista, enriqueciiista,
    // construtiviiista...) como se fosse só o verbo genérico; as listas de
    // papel em -ista não os cobriam
    const specific = [
      'Frutiferiiista, enriqueciiista e construtiviiistas alinhados com o cliente comercial.',
      'Produtiviiista, satisfatoriiista e relevantiiistas alinhados com o cliente comercial.',
      'Principaiiista, diversiiista e variiiistas alinhados com o cliente comercial.',
      'Importantiiista, conjuntiiista e mutuiiistas alinhados com o cliente comercial.',
      'Reciprociiista, compartilhiiista e potencialiiistas alinhados com o cliente comercial.',
      'Possibilidadiiista, alternativiiista e cenarioiiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o frutiferiiista e o enriqueciiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre frutiferiiista e próximos passos.',
      'Frutiferiiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-21 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // frutifer-/enriquec-/construtiv-/produtiv-/satisfator-/relevant-/
    // principa-/divers-/vari-/important-/conjunt-/mutu-/reciproc-/
    // compartilh-/potencial-/possibilidad-/alternativ-/cenario- absorviam
    // quem nomeado em -iiador (frutiferiiador, enriqueciiador,
    // construtiviiador...) como se fosse só o verbo genérico; as bases em
    // ROLE_DOR_BASES não os cobriam
    const specific = [
      'Frutiferiiador, enriqueciiador e construtiviiadores alinhados com o cliente comercial.',
      'Produtiviiador, satisfatoriiador e relevantiiadores alinhados com o cliente comercial.',
      'Principaiiador, diversiiador e variiiadores alinhados com o cliente comercial.',
      'Importantiiador, conjuntiiador e mutuiiadores alinhados com o cliente comercial.',
      'Reciprociiador, compartilhiiador e potencialiiadores alinhados com o cliente comercial.',
      'Possibilidadiiador, alternativiiador e cenarioiiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o frutiferiiador e a enriqueciiadora comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre frutiferiiador e próximos passos.',
      'Frutiferiiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-21 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // frutifer-/enriquec-/construtiv-/produtiv-/satisfator-/relevant-/
    // principa-/divers-/vari-/important-/conjunt-/mutu-/reciproc-/
    // compartilh-/potencial-/possibilidad-/alternativ-/cenario- absorviam
    // quem nomeado em -iiente (frutiferiiente, enriqueciiente,
    // construtiviiente...) como se fosse só o verbo genérico; as listas de
    // papel em -nte não os cobriam
    const specific = [
      'Frutiferiiente, enriqueciiente e construtiviientes alinhados com o cliente comercial.',
      'Produtiviiente, satisfatoriiente e relevantiientes alinhados com o cliente comercial.',
      'Principaiiente, diversiiente e variiientes alinhados com o cliente comercial.',
      'Importantiiente, conjuntiiente e mutuiientes alinhados com o cliente comercial.',
      'Reciprociiente, compartilhiiente e potencialiientes alinhados com o cliente comercial.',
      'Posibilidadiiente, alternativiiente e cenarioiientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o frutiferiiente e o enriqueciiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre frutiferiiente e próximos passos.',
      'Frutiferiientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-21 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // caminh-/horizont-/futur-/perspectiv-/cresc-/expans-/desenvolv-/
    // evolu-/progress-/melhor-/efici-/benefic-/vantag-/impact-/
    // iniciativ-/realiz-/conduz-/promov- absorviam quem nomeada na forma
    // feminina em -iiada (caminhiiada, horizontiiada, futuriiada...) como
    // se fosse só o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Caminhiiada, horizontiiada e futuriiadas alinhadas com o cliente comercial.',
      'Perspectiviiada, cresciiada e expansiiadas alinhadas com o cliente comercial.',
      'Desenvolviiada, evoluiiada e progressiiadas alinhadas com o cliente comercial.',
      'Melhoriiada, eficiiiada e beneficiiadas alinhadas com o cliente comercial.',
      'Vantagiiada, impactiiada e iniciativiiadas alinhadas com o cliente comercial.',
      'Realiziiada, conduziiada e promoviiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a caminhiiada e a horizontiiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre caminhiiada e próximos passos.',
      'Caminhiiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-22 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // caminh-/horizont-/futur-/perspectiv-/cresc-/expans-/desenvolv-/
    // evolu-/progress-/melhor-/efici-/benefic-/vantag-/impact-/
    // iniciativ-/realiz-/conduz-/promov- absorviam quem nomeado em
    // -iiista (caminhiiista, horizontiiista, futuriiista...) como se fosse
    // só o verbo genérico; as listas de papel em -ista não os cobriam
    const specific = [
      'Caminhiiista, horizontiiista e futuriiistas alinhados com o cliente comercial.',
      'Perspectiviiista, cresciiista e expansiiistas alinhados com o cliente comercial.',
      'Desenvolviiista, evoluiiista e progressiiistas alinhados com o cliente comercial.',
      'Melhoriiista, eficiiiista e beneficiiistas alinhados com o cliente comercial.',
      'Vantagiiista, impactiiista e iniciativiiistas alinhados com o cliente comercial.',
      'Realiziiista, conduziiista e promoviiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o caminhiiista e o horizontiiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre caminhiiista e próximos passos.',
      'Caminhiiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-22 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // caminh-/horizont-/futur-/perspectiv-/cresc-/expans-/desenvolv-/
    // evolu-/progress-/melhor-/efici-/benefic-/vantag-/impact-/
    // iniciativ-/realiz-/conduz-/promov- absorviam quem nomeado em
    // -iiador (caminhiiador, horizontiiador, futuriiador...) como se fosse
    // só o verbo genérico; as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Caminhiiador, horizontiiador e futuriiadores alinhados com o cliente comercial.',
      'Perspectiviiador, cresciiador e expansiiadores alinhados com o cliente comercial.',
      'Desenvolviiador, evoluiiador e progressiiadores alinhados com o cliente comercial.',
      'Melhoriiador, eficiiiador e beneficiiadores alinhados com o cliente comercial.',
      'Vantagiiador, impactiiador e iniciativiiadores alinhados com o cliente comercial.',
      'Realiziiador, conduziiador e promoviiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o caminhiiador e o horizontiiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre caminhiiador e próximos passos.',
      'Caminhiiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-22 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // caminh-/horizont-/futur-/perspectiv-/cresc-/expans-/desenvolv-/
    // evolu-/progress-/melhor-/efici-/benefic-/vantag-/impact-/
    // iniciativ-/realiz-/conduz-/promov- absorviam quem nomeado em
    // -iiente (caminhiiente, horizontiiente, futuriiente...) como se fosse
    // só o verbo genérico; as listas de papel em -nte não os cobriam
    const specific = [
      'Caminhiiente, horizontiiente e futuriientes alinhados com o cliente comercial.',
      'Perspectiviiente, cresciiente e expansiientes alinhados com o cliente comercial.',
      'Desenvolviiente, evoluiiente e progressiientes alinhados com o cliente comercial.',
      'Melhoriiente, eficiiiente e beneficiientes alinhados com o cliente comercial.',
      'Vantagiiente, impactiiente e iniciativiientes alinhados com o cliente comercial.',
      'Realiziiente, conduziiente e promoviientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o caminhiiente e o horizontiiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre caminhiiente e próximos passos.',
      'Caminhiientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-22 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // ocorr-/mant-/marc-/remarc-/encaminh-/defin-/program-/detalh-/
    // resultad-/projet-/period-/moment- absorviam quem nomeada na forma
    // feminina em -iiada (ocorriiada, mantiiada, marciiada...) como se
    // fosse só o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Ocorriiada, mantiiada e marciiadas alinhadas com o cliente comercial.',
      'Remarciiada, encaminhiiada e definiiadas alinhadas com o cliente comercial.',
      'Programiiada, detalhiiada e resultadiadas alinhadas com o cliente comercial.',
      'Projetiiada, periodiiada e momentiiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a ocorriiada e a mantiiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre ocorriiada e próximos passos.',
      'Ocorriiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-23 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // ocorr-/mant-/marc-/remarc-/encaminh-/defin-/program-/detalh-/
    // resultad-/projet-/period-/moment- absorviam quem nomeado em -iiista
    // (ocorriiista, mantiiista, marciiista...) como se fosse só o verbo
    // genérico; as listas de papel em -ista não os cobriam
    const specific = [
      'Ocorriiista, mantiiista e marciiistas alinhados com o cliente comercial.',
      'Remarciiista, encaminhiiista e definiiistas alinhados com o cliente comercial.',
      'Programiiista, detalhiiista e resultadiiistas alinhados com o cliente comercial.',
      'Projetiiista, periodiiista e momentiiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o ocorriiista e o mantiiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre ocorriiista e próximos passos.',
      'Ocorriiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-23 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // ocorr-/mant-/marc-/remarc-/encaminh-/defin-/program-/detalh-/
    // resultad-/projet-/period-/moment- absorviam quem nomeado em -iiador
    // (ocorriiador, mantiiador, marciiador...) como se fosse só o verbo
    // genérico; as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Ocorriiador, mantiiador e marciiadores alinhados com o cliente comercial.',
      'Remarciiador, encaminhiiador e definiiadores alinhados com o cliente comercial.',
      'Programiiador, detalhiiador e resultadiiadores alinhados com o cliente comercial.',
      'Projetiiador, periodiiador e momentiiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o ocorriiador e o mantiiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre ocorriiador e próximos passos.',
      'Ocorriiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-23 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // alinh-/convers-/avanc-/nivel-/interag-/reuni-/desafi-/servi-/
    // negoci-/sinerg-/possibilidad-/otimiz-/ocorr-/mant-/marc-/remarc-/
    // encaminh-/defin-/program-/detalh-/resultad-/projet-/period-/moment-
    // absorviam quem nomeado em -iiente (alinhiiente, conversiiente,
    // avanciiente...) como se fosse só o verbo genérico; as listas de papel
    // em -nte não os cobriam
    const specific = [
      'Alinhiiente, conversiiente e avanciientes alinhados com o cliente comercial.',
      'Niveliiente, interagiiente e reuniiientes alinhados com o cliente comercial.',
      'Desafiiiente, serviiiente e negociiientes alinhados com o cliente comercial.',
      'Sinergiiente, posibilidadiiente e otimiziientes alinhados com o cliente comercial.',
      'Ocorriiente, mantiiente e marciientes alinhados com o cliente comercial.',
      'Remarciiente, encaminhiiente e definiientes alinhados com o cliente comercial.',
      'Programiiente, detalhiiente e resultadiientes alinhados com o cliente comercial.',
      'Projetiiente, periodiiente e momentiientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o alinhiiente e o conversiiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre alinhiiente e próximos passos.',
      'Alinhiientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-23 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // alinh-/convers-/discut-/debat-/dialog-/apresent-/demonstr-/explic-/
    // esclarec-/revis-/avali-/analis-/explor-/identific-/mape-/levant-/
    // entend-/compreend- absorviam quem nomeada na forma feminina em
    // -iiiada (alinhiiiada, conversiiiada, discutiiiada...) como se fosse
    // só o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Alinhiiiada, conversiiiada e discutiiiadas alinhadas com o cliente comercial.',
      'Debatiiiada, dialogiiiada e apresentiiiadas alinhadas com o cliente comercial.',
      'Demonstriiiada, expliciiiada e esclareciiiadas alinhadas com o cliente comercial.',
      'Revisiiiada, avaliiiiada e analisiiiadas alinhadas com o cliente comercial.',
      'Exploriiiada, identificiiiada e mapeiiiadas alinhadas com o cliente comercial.',
      'Levantiiiada, entendiiiada e compreendiiiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a alinhiiiada e a conversiiiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre alinhiiiada e próximos passos.',
      'Alinhiiiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-24 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // alinh-/convers-/discut-/debat-/dialog-/apresent-/demonstr-/explic-/
    // esclarec-/revis-/avali-/analis-/explor-/identific-/mape-/levant-/
    // entend-/compreend- absorviam quem nomeado em -iiiista (alinhiiiista,
    // conversiiiista, discutiiiista...) como se fosse só o verbo genérico;
    // as listas de papel em -ista não os cobriam
    const specific = [
      'Alinhiiiista, conversiiiista e discutiiiistas alinhados com o cliente comercial.',
      'Debatiiiista, dialogiiiista e apresentiiiistas alinhados com o cliente comercial.',
      'Demonstriiiista, expliciiiista e esclareciiiistas alinhados com o cliente comercial.',
      'Revisiiiista, avaliiiiista e analisiiiistas alinhados com o cliente comercial.',
      'Exploriiiista, identificiiiista e mapeiiiistas alinhados com o cliente comercial.',
      'Levantiiiista, entendiiiista e compreendiiiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o alinhiiiista e o conversiiiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre alinhiiiista e próximos passos.',
      'Alinhiiiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-24 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // alinh-/convers-/discut-/debat-/dialog-/apresent-/demonstr-/explic-/
    // esclarec-/revis-/avali-/analis-/explor-/identific-/mape-/levant-/
    // entend-/compreend- absorviam quem nomeado em -iiiador (alinhiiiador,
    // conversiiiador, discutiiiador...) como se fosse só o verbo genérico;
    // as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Alinhiiiador, conversiiiador e discutiiiadores alinhados com o cliente comercial.',
      'Debatiiiador, dialogiiiador e apresentiiiadores alinhados com o cliente comercial.',
      'Demonstriiiador, expliciiiador e esclareciiiadores alinhados com o cliente comercial.',
      'Revisiiiador, avaliiiiador e analisiiiadores alinhados com o cliente comercial.',
      'Exploriiiador, identificiiiador e mapeiiiadores alinhados com o cliente comercial.',
      'Levantiiiador, entendiiiador e compreendiiiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o alinhiiiador e o conversiiiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre alinhiiiador e próximos passos.',
      'Alinhiiiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-24 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // alinh-/convers-/discut-/debat-/dialog-/apresent-/demonstr-/explic-/
    // esclarec-/revis-/avali-/analis-/explor-/identific-/mape-/levant-/
    // entend-/compreend- absorviam quem nomeado em -iiiiente
    // (alinhiiiiente, conversiiiiente, discutiiiiente...) como se fosse só
    // o verbo genérico; as listas de papel em -nte não os cobriam
    const specific = [
      'Alinhiiiiente, conversiiiiente e discutiiiientes alinhados com o cliente comercial.',
      'Debatiiiiente, dialogiiiiente e apresentiiiientes alinhados com o cliente comercial.',
      'Demonstriiiiente, expliciiiiente e esclareciiiientes alinhados com o cliente comercial.',
      'Revisiiiiente, avaliiiiiente e analisiiiientes alinhados com o cliente comercial.',
      'Exploriiiiente, identificiiiiente e mapeiiiientes alinhados com o cliente comercial.',
      'Levantiiiiente, entendiiiiente e compreendiiiientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o alinhiiiiente e o conversiiiiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre alinhiiiiente e próximos passos.',
      'Alinhiiiientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-24 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // conhec-/verific-/planej-/organiz-/estrutur-/prepar-/avanc-/
    // prossegu-/continu-/abord-/trat-/sincron-/nivel-/harmoniz-/
    // converg-/aproxim-/interag-/interac- absorviam quem nomeada na forma
    // feminina em -iiiada (conheciiiada, verificiiiada, planejiiiada...)
    // como se fosse só o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Conheciiiada, verificiiiada e planejiiiadas alinhadas com o cliente comercial.',
      'Organiziiiada, estruturiiiada e prepariiiadas alinhadas com o cliente comercial.',
      'Avanciiiada, prosseguiiiada e continuiiiadas alinhadas com o cliente comercial.',
      'Abordiiiada, tratiiiada e sincroniiiadas alinhadas com o cliente comercial.',
      'Niveliiiada, harmoniziiiada e convergiiiadas alinhadas com o cliente comercial.',
      'Aproximiiiada, interagiiiada e interaciiiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a conheciiiada e a verificiiiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre conheciiiada e próximos passos.',
      'Conheciiiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-25 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // conhec-/verific-/planej-/organiz-/estrutur-/prepar-/avanc-/
    // prossegu-/continu-/abord-/trat-/sincron-/nivel-/harmoniz-/
    // converg-/aproxim-/interag-/interac- absorviam quem nomeado em
    // -iiiista (conheciiiista, verificiiiista, planejiiiista...) como se
    // fosse só o verbo genérico; as listas de papel em -ista não os cobriam
    const specific = [
      'Conheciiiista, verificiiiista e planejiiiistas alinhados com o cliente comercial.',
      'Organiziiiista, estruturiiiista e prepariiiistas alinhados com o cliente comercial.',
      'Avanciiiista, prosseguiiiista e continuiiiistas alinhados com o cliente comercial.',
      'Abordiiiista, tratiiiista e sincroniiiistas alinhados com o cliente comercial.',
      'Niveliiiista, harmoniziiiista e convergiiiistas alinhados com o cliente comercial.',
      'Aproximiiiista, interagiiiista e interaciiiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o conheciiiista e o verificiiiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre conheciiiista e próximos passos.',
      'Conheciiiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-25 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // conhec-/verific-/planej-/organiz-/estrutur-/prepar-/avanc-/
    // prossegu-/continu-/abord-/trat-/sincron-/nivel-/harmoniz-/
    // converg-/aproxim-/interag-/interac- absorviam quem nomeado em
    // -iiiador (conheciiiador, verificiiiador, planejiiiador...) como se
    // fosse só o verbo genérico; as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Conheciiiador, verificiiiador e planejiiiadores alinhados com o cliente comercial.',
      'Organiziiiador, estruturiiiador e prepariiiadores alinhados com o cliente comercial.',
      'Avanciiiador, prosseguiiiador e continuiiiadores alinhados com o cliente comercial.',
      'Abordiiiador, tratiiiador e sincroniiiadores alinhados com o cliente comercial.',
      'Niveliiiador, harmoniziiiador e convergiiiadores alinhados com o cliente comercial.',
      'Aproximiiiador, interagiiiador e interaciiiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o conheciiiador e o verificiiiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre conheciiiador e próximos passos.',
      'Conheciiiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-25 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // conhec-/verific-/planej-/organiz-/estrutur-/prepar-/avanc-/
    // prossegu-/continu-/abord-/trat-/sincron-/nivel-/harmoniz-/
    // converg-/aproxim-/interag-/interac- absorviam quem nomeado em
    // -iiiiente (conheciiiiente, verificiiiiente, planejiiiiente...) como
    // se fosse só o verbo genérico; as listas não os cobriam
    const specific = [
      'Conheciiiiente, verificiiiiente e planejiiiientes alinhados com o cliente comercial.',
      'Organiziiiiente, estruturiiiiente e prepariiiientes alinhados com o cliente comercial.',
      'Avanciiiiente, prosseguiiiiente e continuiiiientes alinhados com o cliente comercial.',
      'Abordiiiiente, tratiiiiente e sincroniiiientes alinhados com o cliente comercial.',
      'Niveliiiiente, harmoniziiiiente e convergiiiientes alinhados com o cliente comercial.',
      'Aproximiiiiente, interagiiiiente e interaciiiientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o conheciiiiente e o verificiiiiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre conheciiiiente e próximos passos.',
      'Conheciiiientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-25 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // prospec-/qualific-/aprofund-/fortalec-/estreit-/cultiv-/engaj-/
    // envolv-/particip-/reuni-/encontr-/chamad-/relacion-/parcer-/
    // necess-/expect-/objetiv-/oportun- absorviam quem nomeada na forma
    // feminina em -iiiada (prospeciiiada, qualificiiiada, aprofundiiiada...)
    // como se fosse só o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Prospeciiiada, qualificiiiada e aprofundiiiadas alinhadas com o cliente comercial.',
      'Fortaleciiiada, estreitiiiada e cultiviiiadas alinhadas com o cliente comercial.',
      'Engajiiiada, envolviiiada e participiiiadas alinhadas com o cliente comercial.',
      'Reuniiiiada, encontriiiada e chamadiiiadas alinhadas com o cliente comercial.',
      'Relacioniiiada, parceriiiada e necessiiiadas alinhadas com o cliente comercial.',
      'Expectiiiada, objetiviiiada e oportuniiiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a prospeciiiada e a qualificiiiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre prospeciiiada e próximos passos.',
      'Prospeciiiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-26 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // prospec-/qualific-/aprofund-/fortalec-/estreit-/cultiv-/engaj-/
    // envolv-/particip-/reuni-/encontr-/chamad-/relacion-/parcer-/
    // necess-/expect-/objetiv-/oportun- absorviam quem nomeado na forma
    // em -iiiista (prospeciiiista, qualificiiiista, aprofundiiiista...)
    // como se fosse só o verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Prospeciiiista, qualificiiiista e aprofundiiiistas alinhados com o cliente comercial.',
      'Fortaleciiiista, estreitiiiista e cultiviiiistas alinhados com o cliente comercial.',
      'Engajiiiista, envolviiiista e participiiiistas alinhados com o cliente comercial.',
      'Reuniiiiista, encontriiiista e chamadiiiistas alinhados com o cliente comercial.',
      'Relacioniiiista, parceriiiista e necessiiiistas alinhados com o cliente comercial.',
      'Expectiiiista, objetiviiiista e oportuniiiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o prospeciiiista e o qualificiiiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre prospeciiiista e próximos passos.',
      'Prospeciiiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-26 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // prospec-/qualific-/aprofund-/fortalec-/estreit-/cultiv-/engaj-/
    // envolv-/particip-/reuni-/encontr-/chamad-/relacion-/parcer-/
    // necess-/expect-/objetiv-/oportun- absorviam quem nomeado em
    // -iiiador (prospeciiiador, qualificiiiador, aprofundiiiador...) como se
    // fosse só o verbo genérico; as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Prospeciiiador, qualificiiiador e aprofundiiiadores alinhados com o cliente comercial.',
      'Fortaleciiiador, estreitiiiador e cultiviiiadores alinhados com o cliente comercial.',
      'Engajiiiador, envolviiiador e participiiiadores alinhados com o cliente comercial.',
      'Reuniiiiador, encontriiiador e chamadiiiadores alinhados com o cliente comercial.',
      'Relacioniiiador, parceriiiador e necessiiiadores alinhados com o cliente comercial.',
      'Expectiiiador, objetiviiiador e oportuniiiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o prospeciiiador e o qualificiiiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre prospeciiiador e próximos passos.',
      'Prospeciiiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-26 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // prospec-/qualific-/aprofund-/fortalec-/estreit-/cultiv-/engaj-/
    // envolv-/particip-/reuni-/encontr-/chamad-/relacion-/parcer-/
    // necess-/expect-/objetiv-/oportun- absorviam quem nomeado em
    // -iiiiente (prospeciiiiente, qualificiiiiente, aprofundiiiiente...)
    // como se fosse só o verbo genérico; as listas não os cobriam
    const specific = [
      'Prospeciiiiente, qualificiiiiente e aprofundiiiientes alinhados com o cliente comercial.',
      'Fortaleciiiiente, estreitiiiiente e cultiviiiientes alinhados com o cliente comercial.',
      'Engajiiiiente, envolviiiiente e participiiiientes alinhados com o cliente comercial.',
      'Reuniiiiiente, encontriiiiente e chamadiiiientes alinhados com o cliente comercial.',
      'Relacioniiiiente, parceriiiiente e necessiiiientes alinhados com o cliente comercial.',
      'Expectiiiiente, objetiviiiiente e oportuniiiientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o prospeciiiiente e o qualificiiiiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre prospeciiiiente e próximos passos.',
      'Prospeciiiientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-26 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // desafi-/demand-/interess-/solu-/servi-/produt-/ofert-/mercad-/
    // negoci-/colabor-/cooper-/acompanh-/retom-/reagend-/agend-/contat-/
    // retorn-/client- absorviam quem nomeada na forma feminina em -iiiada
    // (desafiiiiada, demandiiiada, interessiiiada...) como se fosse só o
    // verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Desafiiiiada, demandiiiada e interessiiiadas alinhadas com o cliente comercial.',
      'Soluiiiada, serviiiiada e produtiiiadas alinhadas com o cliente comercial.',
      'Ofertiiiada, mercadiiiada e negociiiiadas alinhadas com o cliente comercial.',
      'Colaboriiiada, cooperiiiada e acompanhiiiadas alinhadas com o cliente comercial.',
      'Retomiiiada, reagendiiiada e agendiiiadas alinhadas com o cliente comercial.',
      'Contatiiiada, retorniiiada e clientiiiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a desafiiiiada e a demandiiiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre desafiiiiada e próximos passos.',
      'Desafiiiiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-27 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // desafi-/demand-/interess-/solu-/servi-/produt-/ofert-/mercad-/
    // negoci-/colabor-/cooper-/acompanh-/retom-/reagend-/agend-/contat-/
    // retorn-/client- absorviam quem nomeado na forma em -iiiista
    // (desafiiiiista, demandiiiista, interessiiiista...) como se fosse só o
    // verbo genérico; as listas de papel não as cobriam
    const specific = [
      'Desafiiiiista, demandiiiista e interessiiiistas alinhados com o cliente comercial.',
      'Soluiiiista, serviiiiista e produtiiiistas alinhados com o cliente comercial.',
      'Ofertiiiista, mercadiiiista e negociiiiistas alinhados com o cliente comercial.',
      'Colaboriiiista, cooperiiiista e acompanhiiiistas alinhados com o cliente comercial.',
      'Retomiiiista, reagendiiiista e agendiiiistas alinhados com o cliente comercial.',
      'Contatiiiista, retorniiiista e clientiiiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o desafiiiiista e o demandiiiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre desafiiiiista e próximos passos.',
      'Desafiiiiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-27 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // desafi-/demand-/interess-/solu-/servi-/produt-/ofert-/mercad-/
    // negoci-/colabor-/cooper-/acompanh-/retom-/reagend-/agend-/contat-/
    // retorn-/client- absorviam quem nomeado em -iiiador (desafiiiiador,
    // demandiiiador, interessiiiador...) como se fosse só o verbo genérico;
    // as bases em ROLE_DOR_BASES não os cobriam
    const specific = [
      'Desafiiiiador, demandiiiador e interessiiiadores alinhados com o cliente comercial.',
      'Soluiiiador, serviiiiador e produtiiiadores alinhados com o cliente comercial.',
      'Ofertiiiador, mercadiiiador e negociiiiadores alinhados com o cliente comercial.',
      'Colaboriiiador, cooperiiiador e acompanhiiiadores alinhados com o cliente comercial.',
      'Retomiiiador, reagendiiiador e agendiiiadores alinhados com o cliente comercial.',
      'Contatiiiador, retorniiiador e clientiiiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o desafiiiiador e o demandiiiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre desafiiiiador e próximos passos.',
      'Desafiiiiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-27 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // desafi-/demand-/interess-/solu-/servi-/produt-/ofert-/mercad-/
    // negoci-/colabor-/cooper-/acompanh-/retom-/reagend-/agend-/
    // contat-/retorn-/client- absorviam quem nomeado em -iiiiente
    // (desafiiiiiente, demandiiiiente, interessiiiiente...) como se
    // fosse só o verbo genérico; as listas não os cobriam
    const specific = [
      'Desafiiiiiente, demandiiiiente e interessiiiientes alinhados com o cliente comercial.',
      'Soluiiiiente, serviiiiiente e produtiiiientes alinhados com o cliente comercial.',
      'Ofertiiiiente, mercadiiiiente e negociiiiientes alinhados com o cliente comercial.',
      'Colaboriiiiente, cooperiiiiente e acompanhiiiientes alinhados com o cliente comercial.',
      'Retomiiiiente, reagendiiiiente e agendiiiientes alinhados com o cliente comercial.',
      'Contatiiiiente, retorniiiiente e clientiiiientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o desafiiiiiente e o demandiiiiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo em -nte isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre desafiiiiiente e próximos passos.',
      'Desafiiiiientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-27 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // comerc-/estrateg-/proveitos-/frutifer-/enriquec-/construtiv-/
    // produtiv-/satisfator-/relevant-/principa-/divers-/vari-/
    // important-/conjunt-/mutu-/reciproc-/compartilh-/sinerg- absorviam
    // quem nomeada na forma feminina em -iiiada (comerciiiada,
    // estrategiiiada, proveitosiiiada...) como se fosse só o verbo
    // genérico; as listas de papel não as cobriam
    const specific = [
      'Comerciiiada, estrategiiiada e proveitosiiiadas alinhadas com o cliente comercial.',
      'Frutiferiiiada, enriqueciiiada e construtiviiiadas alinhadas com o cliente comercial.',
      'Produtiviiiada, satisfatoriiiada e relevantiiiadas alinhadas com o cliente comercial.',
      'Principaiiiada, diversiiiada e variiiiadas alinhadas com o cliente comercial.',
      'Importantiiiada, conjuntiiiada e mutuiiiadas alinhadas com o cliente comercial.',
      'Reciprociiiada, compartilhiiiada e sinergiiiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a comerciiiada e a estrategiiiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre comerciiiada e próximos passos.',
      'Comerciiiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-28 papel em -ista absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // comerc-/estrateg-/proveitos-/frutifer-/enriquec-/construtiv-/
    // produtiv-/satisfator-/relevant-/principa-/divers-/vari-/
    // important-/conjunt-/mutu-/reciproc-/compartilh-/sinerg- absorviam
    // quem nomeado na forma em -iiiista (comerciiiista, estrategiiiista,
    // proveitosiiiista...) como se fosse só o verbo genérico; as listas de
    // papel não as cobriam
    const specific = [
      'Comerciiiista, estrategiiiista e proveitosiiiistas alinhados com o cliente comercial.',
      'Frutiferiiiista, enriqueciiiista e construtiviiiistas alinhados com o cliente comercial.',
      'Produtiviiiista, satisfatoriiiista e relevantiiiistas alinhados com o cliente comercial.',
      'Principaiiiista, diversiiiista e variiiiistas alinhados com o cliente comercial.',
      'Importantiiiista, conjuntiiiista e mutuiiiistas alinhados com o cliente comercial.',
      'Reciprociiiista, compartilhiiiista e sinergiiiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o comerciiiista e o estrategiiiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre comerciiiista e próximos passos.',
      'Comerciiiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-28 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // comerci-/estrategi-/proveitosi-/frutiferi-/enriqueci-/construtivi-/
    // produtivi-/satisfatori-/relevanti-/principai-/diversi-/varii-/
    // importanti-/conjunti-/mutui-/reciproci-/compartilhi-/sinergi-
    // absorviam quem nomeado em -iiiador (comerciiiador, estrategiiiador,
    // proveitosiiiador...) como se fosse só o verbo genérico; as bases em
    // ROLE_DOR_BASES não os cobriam
    const specific = [
      'Comerciiiador, estrategiiiador e proveitosiiiadores alinhados com o cliente comercial.',
      'Frutiferiiiador, enriqueciiiador e construtiviiiadores alinhados com o cliente comercial.',
      'Produtiviiiador, satisfatoriiiador e relevantiiiadores alinhados com o cliente comercial.',
      'Principaiiiador, diversiiiador e variiiiadores alinhados com o cliente comercial.',
      'Importantiiiador, conjuntiiiador e mutuiiiadores alinhados com o cliente comercial.',
      'Reciprociiiador, compartilhiiiador e sinergiiiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o comerciiiador e o estrategiiiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre comerciiiador e próximos passos.',
      'Comerciiiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-28 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // comerc-/estrateg-/proveitos-/frutifer-/enriquec-/construtiv-/
    // produtiv-/satisfator-/relevant-/principa-/divers-/vari-/
    // important-/conjunt-/mutu-/reciproc-/compartilh-/sinerg- absorviam
    // quem nomeado na forma em -iiiiente (comerciiiiente,
    // estrategiiiiente, proveitosiiiiente...) como se fosse só o verbo
    // genérico; as listas de papel não os cobriam
    const specific = [
      'Comerciiiiente, estrategiiiiente e proveitosiiiientes alinhados com o cliente comercial.',
      'Frutiferiiiiente, enriqueciiiiente e construtiviiiientes alinhados com o cliente comercial.',
      'Produtiviiiiente, satisfatoriiiiente e relevantiiiientes alinhados com o cliente comercial.',
      'Principaiiiiente, diversiiiiente e variiiiientes alinhados com o cliente comercial.',
      'Importantiiiiente, conjuntiiiiente e mutuiiiientes alinhados com o cliente comercial.',
      'Reciprociiiiente, compartilhiiiiente e sinergiiiientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o comerciiiiente e o estrategiiiiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre comerciiiiente e próximos passos.',
      'Comerciiiientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-28 papel feminino absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // potencial-/possibilidad-/alternativ-/cenario-/caminh-/horizont-/
    // futur-/perspectiv-/cresc-/expans-/desenvolv-/evolu-/
    // progress-/melhor-/otimiz-/efici-/benefic-/vantag- absorviam
    // quem nomeada na forma feminina em -iiiada (potencialiiiada,
    // possibilidadiiiada, alternativiiiada...) como se fosse só o verbo
    // genérico; as listas de papel não as cobriam
    const specific = [
      'Potencialiiiada, possibilidadiiiada e alternativiiiadas alinhadas com o cliente comercial.',
      'Cenarioiiiada, caminhiiiada e horizontiiiadas alinhadas com o cliente comercial.',
      'Futuriiiada, perspectiviiiada e cresciiiadas alinhadas com o cliente comercial.',
      'Expansiiiada, desenvolviiiada e evoluiiiadas alinhadas com o cliente comercial.',
      'Progressiiiada, melhoriiiada e otimiziiiadas alinhadas com o cliente comercial.',
      'Eficiiiiada, beneficiiiada e vantagiiiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a potencialiiiada e a possibilidadiiiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre potencialiiiada e próximos passos.',
      'Potencialiiiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-29 papel absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // potencial-/possibilidad-/alternativ-/cenario-/caminh-/horizont-/
    // futur-/perspectiv-/cresc-/expans-/desenvolv-/evolu-/
    // progress-/melhor-/otimiz-/efici-/benefic-/vantag- absorviam
    // quem nomeado em -iiiista (potencialiiiista, possibilidadiiiista,
    // alternativiiiista...) como se fosse só o verbo genérico; as listas
    // de papel não as cobriam
    const specific = [
      'Potencialiiiista, possibilidadiiiista e alternativiiiistas alinhados com o cliente comercial.',
      'Cenarioiiiista, caminhiiiista e horizontiiiistas alinhados com o cliente comercial.',
      'Futuriiiista, perspectiviiiista e cresciiiistas alinhados com o cliente comercial.',
      'Expansiiiista, desenvolviiiista e evoluiiiistas alinhados com o cliente comercial.',
      'Progressiiiista, melhoriiiista e otimiziiiistas alinhados com o cliente comercial.',
      'Eficiiiiista, beneficiiiista e vantagiiiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o potencialiiiista e o possibilidadiiiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre potencialiiiista e próximos passos.',
      'Potencialiiiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-29 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // potencial-/possibilidad-/alternativ-/cenario-/caminh-/horizont-/
    // futur-/perspectiv-/cresc-/expans-/desenvolv-/evolu-/
    // progress-/melhor-/otimiz-/efici-/benefic-/vantag- absorviam
    // quem nomeado em -iiiador (potencialiiiador, possibilidadiiiador,
    // alternativiiiador...) como se fosse só o verbo genérico; as bases em
    // ROLE_DOR_BASES não os cobriam
    const specific = [
      'Potencialiiiador, possibilidadiiiador e alternativiiiadores alinhados com o cliente comercial.',
      'Cenarioiiiador, caminhiiiador e horizontiiiadores alinhados com o cliente comercial.',
      'Futuriiiador, perspectiviiiador e cresciiiadores alinhados com o cliente comercial.',
      'Expansiiiador, desenvolviiiador e evoluiiiadores alinhados com o cliente comercial.',
      'Progressiiiador, melhoriiiador e otimiziiiadores alinhados com o cliente comercial.',
      'Eficiiiiador, beneficiiiador e vantagiiiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o potencialiiiador e o possibilidadiiiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre potencialiiiador e próximos passos.',
      'Potencialiiiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-29 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // potencial-/possibilidad-/alternativ-/cenario-/caminh-/horizont-/
    // futur-/perspectiv-/cresc-/expans-/desenvolv-/evolu-/
    // progress-/melhor-/otimiz-/efici-/benefic-/vantag- absorviam
    // quem nomeado na forma em -iiiiente (potencialiiiiente,
    // possibilidadiiiiente, alternativiiiiente...) como se fosse só o
    // verbo genérico; as listas de papel não os cobriam
    const specific = [
      'Potencialiiiiente, possibilidadiiiiente e alternativiiiientes alinhados com o cliente comercial.',
      'Cenarioiiiiente, caminhiiiiente e horizontiiiientes alinhados com o cliente comercial.',
      'Futuriiiiente, perspectiviiiiente e cresciiiientes alinhados com o cliente comercial.',
      'Expansiiiiente, desenvolviiiiente e evoluiiiientes alinhados com o cliente comercial.',
      'Progressiiiiente, melhoriiiiente e otimiziiiientes alinhados com o cliente comercial.',
      'Eficiiiiiente, beneficiiiiente e vantagiiiientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description:
            'Retomar o potencialiiiiente e o possibilidadiiiiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre potencialiiiiente e próximos passos.',
      'Potencialiiiientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: FEMININOS-29 quem nomeada em -iiiada absorvida por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // impact-/iniciativ-/proxim-/realiz-/conduz-/promov-/ocorr-/mant-/
    // marc-/remarc-/encaminh-/defin-/program-/detalh-/resultad-/projet-/
    // period-/moment- absorviam quem nomeada na forma feminina em -iiiada
    // (impactiiiada, iniciativiiiada, proximiiiada...) como se fosse só o
    // verbo genérico; as listas de papel não as cobriam. Último bloco dos
    // 126 radicais de GENERIC_STEMS nesta forma
    const specific = [
      'Impactiiiada, iniciativiiiada e proximiiiadas alinhadas com o cliente comercial.',
      'Realiziiiada, conduziiiada e promoviiiadas alinhadas com o cliente comercial.',
      'Ocorriiiada, mantiiiada e marciiiadas alinhadas com o cliente comercial.',
      'Remarciiiada, encaminhiiiada e definiiiadas alinhadas com o cliente comercial.',
      'Programiiiada, detalhiiiada e resultadiiiadas alinhadas com o cliente comercial.',
      'Projetiiiada, periodiiiada e momentiiiadas alinhadas com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar a impactiiiada e a iniciativiiiada comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem única cercada de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre impactiiiada e próximos passos.',
      'Impactiiiadas alinhadas com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: ISTAS-30 papel absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // impact-/iniciativ-/proxim-/realiz-/conduz-/promov-/ocorr-/mant-/
    // marc-/remarc-/encaminh-/defin-/program-/detalh-/resultad-/projet-/
    // period-/moment- absorviam quem nomeado em -iiiista (impactiiiista,
    // iniciativiiiista, proximiiiista...) como se fosse só o verbo
    // genérico; as listas de papel não as cobriam. Último bloco dos 126
    // radicais de GENERIC_STEMS nesta forma
    const specific = [
      'Impactiiiista, iniciativiiiista e proximiiiistas alinhados com o cliente comercial.',
      'Realiziiiista, conduziiiista e promoviiiistas alinhados com o cliente comercial.',
      'Ocorriiiista, mantiiiista e marciiiistas alinhados com o cliente comercial.',
      'Remarciiiista, encaminhiiiista e definiiiistas alinhados com o cliente comercial.',
      'Programiiiista, detalhiiiista e resultadiiiistas alinhados com o cliente comercial.',
      'Projetiiiista, periodiiiista e momentiiiistas alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o impactiiiista e o iniciativiiiista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre impactiiiista e próximos passos.',
      'Impactiiiistas alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: DORES-30 papel em -dor/-or absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // impact-/iniciativ-/proxim-/realiz-/conduz-/promov-/ocorr-/mant-/
    // marc-/remarc-/encaminh-/defin-/program-/detalh-/resultad-/projet-/
    // period-/moment- absorviam quem nomeado em -iiiador (impactiiiador,
    // iniciativiiiador, proximiiiador...) como se fosse só o verbo
    // genérico; as bases em ROLE_DOR_BASES não os cobriam. Último bloco
    // dos 126 radicais de GENERIC_STEMS nesta forma
    const specific = [
      'Impactiiiador, iniciativiiiador e proximiiiadores alinhados com o cliente comercial.',
      'Realiziiiador, conduziiiador e promoviiiadores alinhados com o cliente comercial.',
      'Ocorriiiador, mantiiiador e marciiiadores alinhados com o cliente comercial.',
      'Remarciiiador, encaminhiiiador e definiiiadores alinhados com o cliente comercial.',
      'Programiiiador, detalhiiiador e resultadiiiadores alinhados com o cliente comercial.',
      'Projetiiiador, periodiiiador e momentiiiadores alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o impactiiiador e o iniciativiiiador comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre impactiiiador e próximos passos.',
      'Impactiiiadores alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: NTES-30 papel em -nte absorvido por radical não é fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // impact-/iniciativ-/proxim-/realiz-/conduz-/promov-/ocorr-/mant-/
    // marc-/remarc-/encaminh-/defin-/program-/detalh-/resultad-/projet-/
    // period-/moment- absorviam quem nomeado na forma em -iiiiente
    // (impactiiiiente, iniciativiiiiente, proximiiiiente...) como se
    // fosse só o verbo genérico; as listas de papel não os cobriam.
    // Último bloco dos 126 radicais de GENERIC_STEMS nesta forma
    const specific = [
      'Impactiiiiente, iniciativiiiiente e proximiiiientes alinhados com o cliente comercial.',
      'Realiziiiiente, conduziiiiente e promoviiiientes alinhados com o cliente comercial.',
      'Ocorriiiiente, mantiiiiente e marciiiientes alinhados com o cliente comercial.',
      'Remarciiiiente, encaminhiiiiente e definiiiientes alinhados com o cliente comercial.',
      'Programiiiiente, detalhiiiiente e resultadiiiientes alinhados com o cliente comercial.',
      'Projetiiiiente, periodiiiiente e momentiiiientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o impactiiiiente e o iniciativiiiiente comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre impactiiiiente e próximos passos.',
      'Impactiiiientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: PAPEL-FORA-LISTAS lacunas das formas auditadas não são fallback', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const genericAction = [
      { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
    ];
    // Conferência sistemática sobre os 126 radicais de GENERIC_STEMS:
    // as formas -iiada/-iiiada/-iiista/-iiiista/-iiiiente estão completas,
    // mas -iada/-ista/-iista/-iente/-iiente tinham lacunas pontuais
    // (reuniiada, avaliista, reuniiista, serviiente, proximiiente...)
    // absorvidas pelo radical genérico como se fossem só o verbo.
    const specific = [
      'Reuniiada, otimiziada e eficiiadas alinhadas com o cliente comercial.',
      'Proximiada, analisiado e reuniiados alinhados com o cliente comercial.',
      'Avaliista, prospecista e principaistas alinhados com o cliente comercial.',
      'Eficiista, reuniiista e comerciistas alinhados com o cliente comercial.',
      'Otimiziista, eficiiista e beneficiistas alinhados com o cliente comercial.',
      'Proximiista, serviiente e negociientes alinhados com o cliente comercial.',
      'Comerciente, eficiiente e beneficientes alinhados com o cliente comercial.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    specific.push({
      ...shell,
      executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
      actionItems: [
        {
          assignee: 'Equipe Comercial',
          description: 'Retomar o proximiiente e o avaliista comercial com o cliente',
        },
      ],
    });
    for (const variant of specific) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
    // quem único cercado de alinhamento segue fallback pelo limiar residual;
    // adjetivo isolado segue genérico
    const generic = [
      'Alinhamento comercial com cliente sobre reuniiada e próximos passos.',
      'Proximiientes alinhados com o cliente comercial.',
      'Alinhamento impactante com cliente comercial sobre próximos passos.',
    ].map((executiveSummary) => ({ ...shell, executiveSummary, actionItems: genericAction }));
    for (const variant of generic) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).rejects.toMatchObject({ name: 'MeetingSynthesisFallbackError' });
    }
  });

  it('synthesis: específico longo/com dígito concreto não é fallback genérico', async () => {
    const shell = {
      keyPainsIdentified: [],
      agreedPoints: [],
      unresolvedObjections: [],
      sentimentScore: 'Neutro / Cauteloso',
    };
    const variants = [
      // resumo longo com nome, percentual e termos concretos + ação genérica
      {
        ...shell,
        executiveSummary:
          'Reunião com o cliente para alinhamento de oportunidades: Maria relatou aumento de ' +
          '18% no custo de frete da rota Sul e pediu revisão da proposta antes da renovação ' +
          'do contrato em 30 dias.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
        ],
      },
      // valor + data são sinal concreto, mesmo com ação genérica
      {
        ...shell,
        executiveSummary:
          'Reunião com cliente para alinhamento comercial sobre oportunidade de R$ 50 mil ' +
          'com retorno em 20/12.',
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
        ],
      },
      // resumo genérico + ação com objeto concreto e dígito
      {
        ...shell,
        executiveSummary: 'Conversa com o cliente sobre próximos passos comerciais.',
        actionItems: [
          {
            assignee: 'Equipe Comercial',
            description:
              'Agendar nova conversa para revisar proposta de frete da rota Sul em 7 dias',
          },
        ],
      },
    ];
    for (const variant of variants) {
      const port = { synthesizeMeeting: vi.fn(async () => variant) };
      await expect(
        synthesizeMeetingWithDeadline(
          port as never,
          { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
          { timeoutMs: 5_000 },
        ),
      ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
    }
  });

  it('synthesis: síntese fina mas específica (resumo concreto + follow-up) não é fallback', async () => {
    const port = {
      synthesizeMeeting: vi.fn(async () => ({
        executiveSummary: 'Cliente pediu revisão do frete da rota Sul com prazo de 30 dias.',
        keyPainsIdentified: [],
        agreedPoints: [],
        unresolvedObjections: [],
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
        ],
        sentimentScore: 'Neutro / Cauteloso',
      })),
    };
    await expect(
      synthesizeMeetingWithDeadline(
        port as never,
        { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
        { timeoutMs: 5_000 },
      ),
    ).resolves.toMatchObject({ sentimentScore: 'Neutro / Cauteloso' });
  });

  it('synthesis: saída neutra com conteúdo real da reunião não é confundida com fallback', async () => {
    const port = {
      synthesizeMeeting: vi.fn(async () => ({
        executiveSummary: 'Reunião realizada com o cliente para alinhamento de oportunidades.',
        keyPainsIdentified: ['custo de frete'],
        agreedPoints: [],
        unresolvedObjections: [],
        actionItems: [
          { assignee: 'Equipe Comercial', description: 'Realizar follow-up pós-reunião' },
        ],
        sentimentScore: 'Neutro / Cauteloso',
      })),
    };
    await expect(
      synthesizeMeetingWithDeadline(
        port as never,
        { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
        { timeoutMs: 5_000 },
      ),
    ).resolves.toMatchObject({ keyPainsIdentified: ['custo de frete'] });
  });

  it('synthesis: item em branco e dealStage vazio rejeitam nomeando o campo', async () => {
    const base = {
      executiveSummary: 'ok',
      keyPainsIdentified: ['  '],
      agreedPoints: [],
      unresolvedObjections: [],
      actionItems: [],
      sentimentScore: 'Positivo',
    };
    const port = { synthesizeMeeting: vi.fn(async () => base) };
    await expect(
      synthesizeMeetingWithDeadline(
        port as never,
        { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
        { timeoutMs: 5_000 },
      ),
    ).rejects.toThrow('keyPainsIdentified');

    const port2 = {
      synthesizeMeeting: vi.fn(async () => ({
        ...base,
        keyPainsIdentified: [],
        dealStageRecommendation: ' ',
      })),
    };
    await expect(
      synthesizeMeetingWithDeadline(
        port2 as never,
        { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
        { timeoutMs: 5_000 },
      ),
    ).rejects.toThrow('dealStageRecommendation');
  });

  it('synthesis: só signal mantém o deadline padrão de 180s', async () => {
    vi.useFakeTimers();
    try {
      const port = { synthesizeMeeting: vi.fn(() => new Promise<never>(() => {})) };
      const controller = new AbortController();
      const pending = synthesizeMeetingWithDeadline(
        port,
        { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
        { signal: controller.signal },
      );
      const assertion = expect(pending).rejects.toMatchObject({ name: 'TimeoutError' });
      await vi.advanceTimersByTimeAsync(MEETING_SYNTHESIS_TIMEOUT_MS);
      await assertion;
      expect(port.synthesizeMeeting).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('synthesis: abort durante a chamada rejeita sem esperar a porta', async () => {
    const port = { synthesizeMeeting: vi.fn(() => new Promise<never>(() => {})) };
    const controller = new AbortController();
    const pending = synthesizeMeetingWithDeadline(
      port,
      { meetingTitle: 'R', participants: [], rawTranscript: 'texto' },
      { signal: controller.signal, timeoutMs: 5_000 },
    );
    controller.abort(new Error('cliente desconectou'));
    await expect(pending).rejects.toThrow('cliente desconectou');
    expect(port.synthesizeMeeting).toHaveBeenCalledTimes(1);
  });
});
