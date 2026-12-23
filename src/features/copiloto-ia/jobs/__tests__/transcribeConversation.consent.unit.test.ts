import { afterEach, describe, expect, it, vi } from 'vitest';

// Achado real de finalização (2026-09-04): runTranscribeConversationJob enviava áudio real
// (Whisper) e texto real da conversa (extractConversationIntelligence/
// evaluateConversationCoaching) a provedores de IA externos sem checar
// assertPiiExternalConsent — a mesma trava LGPD que já protege WhatsApp/SDR/Ops/Learning/
// Supervisor (ver conversation-intelligence.service.test.ts, mesmo padrão de mock aqui).
const mockEnv: Record<string, unknown> = { AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS: '*' };
vi.mock('../../../../config/env.js', () => ({ env: mockEnv }));

vi.mock('../../../../lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('../../../../lib/async-context.js', () => ({
  requestContext: { run: (_ctx: unknown, fn: () => unknown) => fn() },
}));

vi.mock('../../../../lib/ai/budget.js', () => ({
  assertAiBudgetNotExceeded: vi.fn().mockResolvedValue(undefined),
}));

const transcribeAudioWithWhisper = vi.fn();
const isWhisperConfigured = vi.fn().mockReturnValue(true);
vi.mock('../../infra/whisperTranscription.service.js', () => ({
  transcribeAudioWithWhisper: (...args: unknown[]) => transcribeAudioWithWhisper(...args),
  isWhisperConfigured: () => isWhisperConfigured(),
  WHISPER_USD_PER_MINUTE: 0.006,
  WHISPER_MAX_AUDIO_BYTES: 25 * 1024 * 1024,
}));

const extractConversationIntelligence = vi.fn();
vi.mock('../../infra/conversationIntelligence.service.js', () => ({
  extractConversationIntelligence: (...args: unknown[]) => extractConversationIntelligence(...args),
}));

const evaluateConversationCoaching = vi.fn();
vi.mock('../../infra/coachingEvaluation.service.js', () => ({
  evaluateConversationCoaching: (...args: unknown[]) => evaluateConversationCoaching(...args),
}));

vi.mock('../../../../lib/storage/index.js', () => ({
  getDownloadUrl: vi.fn().mockResolvedValue({ signedUrl: 'https://example.com/audio.webm' }),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: { aILog: { create: vi.fn().mockResolvedValue({}) } },
}));

const getConversationState = vi.fn();
const getConversationById = vi.fn().mockResolvedValue({ transcriptSegments: [], insights: [] });
const updateTranscriptionStatus = vi.fn().mockResolvedValue(undefined);
vi.mock('../../infra/PrismaCopilotoIaRepository.js', () => ({
  PrismaCopilotoIaRepository: function PrismaCopilotoIaRepository(this: unknown) {
    Object.assign(this as object, {
      getConversationState: (...args: unknown[]) => getConversationState(...args),
      getConversationById: (...args: unknown[]) => getConversationById(...args),
      updateTranscriptionStatus: (...args: unknown[]) => updateTranscriptionStatus(...args),
      getLeadProbability: vi.fn().mockResolvedValue(50),
    });
  },
}));

const markFailed = vi.fn().mockResolvedValue(undefined);
const markReady = vi.fn().mockResolvedValue(undefined);
const addTranscriptSegments = vi.fn().mockResolvedValue(undefined);
const createInsight = vi.fn().mockResolvedValue(undefined);
const getCoachingEvaluation = vi.fn().mockResolvedValue(null);
const recordCoachingEvaluation = vi.fn().mockResolvedValue(undefined);
const listDealHealthSnapshots = vi.fn().mockResolvedValue([]);
const recordDealHealthSnapshot = vi.fn().mockResolvedValue(undefined);
vi.mock('../../application/CopilotoIaUseCases.js', () => ({
  runWithCopilotoSystemActor: (fn: () => unknown) => fn(),
  // Proxy: qualquer método não explicitamente mockado (markReady, addTranscriptSegments,
  // createInsight etc. — chamados só DEPOIS do ponto que este teste verifica) vira um no-op
  // resolvido, para não precisar enumerar o pipeline inteiro só para provar a trava de
  // consentimento no início dele.
  CopilotoIaUseCases: function CopilotoIaUseCases(this: unknown) {
    return new Proxy(
      {
        markFailed: (...args: unknown[]) => markFailed(...args),
        markReady: (...args: unknown[]) => markReady(...args),
        addTranscriptSegments: (...args: unknown[]) => addTranscriptSegments(...args),
        createInsight: (...args: unknown[]) => createInsight(...args),
        getCoachingEvaluation: (...args: unknown[]) => getCoachingEvaluation(...args),
        recordCoachingEvaluation: (...args: unknown[]) => recordCoachingEvaluation(...args),
        listDealHealthSnapshots: (...args: unknown[]) => listDealHealthSnapshots(...args),
        recordDealHealthSnapshot: (...args: unknown[]) => recordDealHealthSnapshot(...args),
      },
      {
        get: (target, prop) =>
          prop in target ? (target as never)[prop] : vi.fn().mockResolvedValue(undefined),
      },
    );
  },
}));

const { runTranscribeConversationJob, enqueueTranscribeConversationJob } = await import(
  '../transcribeConversation.worker.js'
);

const fakeDeps = { meetingSynthesisPort: { synthesizeMeeting: vi.fn() } };

afterEach(() => {
  vi.clearAllMocks();
  mockEnv.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = '*';
  getConversationById.mockResolvedValue({ transcriptSegments: [], insights: [] });
  getCoachingEvaluation.mockResolvedValue(null);
  listDealHealthSnapshots.mockResolvedValue([]);
  isWhisperConfigured.mockReturnValue(true);
});

describe('transcribeConversation.worker — trava de consentimento LGPD (base legal para IA externa)', () => {
  it('bloqueia sem base legal registrada: nunca chama Whisper nem extração de inteligência', async () => {
    mockEnv.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = undefined;
    getConversationState.mockResolvedValueOnce({
      audioObjectKey: 'audio/real-key.webm',
      audioMimeType: 'audio/webm',
      consentStatus: 'GRANTED',
    });

    await runTranscribeConversationJob(
      { conversationId: 'conv-1', organizationId: 'org-sem-consentimento' },
      fakeDeps,
    );

    expect(transcribeAudioWithWhisper).not.toHaveBeenCalled();
    expect(extractConversationIntelligence).not.toHaveBeenCalled();
    expect(evaluateConversationCoaching).not.toHaveBeenCalled();
    expect(markFailed).toHaveBeenCalledWith('org-sem-consentimento', 'conv-1');
    expect(updateTranscriptionStatus).toHaveBeenCalledWith(
      'org-sem-consentimento',
      'conv-1',
      expect.objectContaining({ transcriptionError: expect.stringContaining('base legal LGPD') }),
    );
  });

  it('com base legal registrada, segue até o ponto de chamar o Whisper', async () => {
    mockEnv.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = 'org-1';
    getConversationState.mockResolvedValueOnce({
      audioObjectKey: 'audio/real-key.webm',
      audioMimeType: 'audio/webm',
      consentStatus: 'GRANTED',
    });
    transcribeAudioWithWhisper.mockResolvedValueOnce({
      text: '',
      durationSeconds: 1,
      segments: [],
    });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(new ArrayBuffer(8), { status: 200 }));

    await runTranscribeConversationJob(
      { conversationId: 'conv-1', organizationId: 'org-1' },
      fakeDeps,
    );

    expect(transcribeAudioWithWhisper).toHaveBeenCalledTimes(1);
    expect(markFailed).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it.each(['PENDING', 'DECLINED'] as const)(
    'bloqueia com consentimento do participante %s: nunca chama Whisper nem extração',
    async (consentStatus) => {
      getConversationState.mockResolvedValueOnce({
        audioObjectKey: 'audio/real-key.webm',
        audioMimeType: 'audio/webm',
        consentStatus,
      });

      await runTranscribeConversationJob(
        { conversationId: 'conv-1', organizationId: 'org-1' },
        fakeDeps,
      );

      expect(transcribeAudioWithWhisper).not.toHaveBeenCalled();
      expect(extractConversationIntelligence).not.toHaveBeenCalled();
      expect(evaluateConversationCoaching).not.toHaveBeenCalled();
      expect(markFailed).toHaveBeenCalledWith('org-1', 'conv-1');
      expect(updateTranscriptionStatus).toHaveBeenCalledWith(
        'org-1',
        'conv-1',
        expect.objectContaining({
          transcriptionError: expect.stringContaining('Consentimento de gravação do participante'),
        }),
      );
    },
  );

  it.each(['READY', 'FAILED', 'CANCELLED'] as const)(
    'estado final %s: descarta sem chamar Whisper (job duplicado não repaga transcrição)',
    async (status) => {
      getConversationState.mockResolvedValueOnce({
        audioObjectKey: 'audio/real-key.webm',
        audioMimeType: 'audio/webm',
        consentStatus: 'GRANTED',
        status,
      });

      await runTranscribeConversationJob(
        { conversationId: 'conv-1', organizationId: 'org-1' },
        fakeDeps,
      );

      expect(transcribeAudioWithWhisper).not.toHaveBeenCalled();
      expect(markFailed).not.toHaveBeenCalled();
    },
  );

  it('falha em tentativa intermediária não marca FAILED (retry do BullMQ continua viável)', async () => {
    getConversationState.mockResolvedValueOnce({
      audioObjectKey: 'audio/real-key.webm',
      audioMimeType: 'audio/webm',
      consentStatus: 'GRANTED',
      status: 'PROCESSING',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(8),
      }),
    );
    transcribeAudioWithWhisper.mockRejectedValueOnce(new Error('Whisper 503'));

    await expect(
      runTranscribeConversationJob(
        { conversationId: 'conv-1', organizationId: 'org-1' },
        fakeDeps,
        {
          attemptsMade: 0,
          attempts: 3,
        },
      ),
    ).rejects.toThrow('Whisper 503');
    expect(markFailed).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('retry com segmentos já gravados: não baixa nem rechama o Whisper, usa o texto persistido', async () => {
    getConversationState.mockResolvedValueOnce({
      audioObjectKey: 'audio/real-key.webm',
      audioMimeType: 'audio/webm',
      consentStatus: 'GRANTED',
      status: 'PROCESSING',
    });
    getConversationById.mockResolvedValueOnce({
      transcriptSegments: [{ text: 'olá, tudo bem?' }, { text: 'o preço está alto.' }],
      insights: [],
      transcriptionCompletedAt: new Date('2026-12-17T19:00:00Z'),
    });
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    fakeDeps.meetingSynthesisPort.synthesizeMeeting.mockResolvedValueOnce({
      sentimentScore: 'Positivo',
    });
    extractConversationIntelligence.mockResolvedValueOnce({
      objections: [{ text: 'preço alto', resolved: false }],
      competitors: [],
      buyingSignals: [],
      complaints: [],
      promises: [],
      blockers: [],
    });
    evaluateConversationCoaching.mockResolvedValueOnce({ rubric: {}, overallScore: 80 });

    await runTranscribeConversationJob(
      { conversationId: 'conv-1', organizationId: 'org-1' },
      fakeDeps,
      { attemptsMade: 1, attempts: 3 },
    );

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(transcribeAudioWithWhisper).not.toHaveBeenCalled();
    expect(addTranscriptSegments).not.toHaveBeenCalled();
    expect(fakeDeps.meetingSynthesisPort.synthesizeMeeting).toHaveBeenCalledWith(
      expect.objectContaining({ rawTranscript: 'olá, tudo bem? o preço está alto.' }),
    );
    expect(extractConversationIntelligence).toHaveBeenCalledWith(
      'olá, tudo bem? o preço está alto.',
    );
    expect(createInsight).toHaveBeenCalledWith(
      'org-1',
      'conv-1',
      expect.objectContaining({ type: 'objecao' }),
    );
    expect(recordCoachingEvaluation).toHaveBeenCalledTimes(1);
    expect(markReady).toHaveBeenCalledWith('org-1', 'conv-1');
    vi.unstubAllGlobals();
  });

  it('retry após efeitos gravados: não duplica resumo/insight/coaching/snapshot', async () => {
    getConversationState.mockResolvedValueOnce({
      audioObjectKey: 'audio/real-key.webm',
      audioMimeType: 'audio/webm',
      consentStatus: 'GRANTED',
      status: 'PROCESSING',
      leadId: 'lead-1',
    });
    getConversationById.mockResolvedValueOnce({
      transcriptSegments: [{ text: 'o preço está alto.' }],
      transcriptionCompletedAt: new Date('2026-12-17T19:00:00Z'),
      insights: [
        { type: 'resumo', valueJson: { sentimentScore: 'Negativo' } },
        { type: 'objecao', valueJson: { resolved: false, text: 'preço alto' } },
        {
          type: 'inteligencia_extraida',
          valueJson: { unresolvedObjectionsCount: 1, buyingSignalsCount: 0 },
        },
      ],
    });
    extractConversationIntelligence.mockResolvedValueOnce({
      objections: [{ text: 'preço alto', resolved: false }],
      competitors: [],
      buyingSignals: [],
      complaints: [],
      promises: [],
      blockers: [],
    });
    getCoachingEvaluation.mockResolvedValueOnce({ id: 'coach-1', overallScore: 80 });
    listDealHealthSnapshots.mockResolvedValueOnce([
      { id: 'snap-1', factorsJson: { conversationId: 'conv-1' } },
    ]);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    await runTranscribeConversationJob(
      { conversationId: 'conv-1', organizationId: 'org-1' },
      fakeDeps,
      { attemptsMade: 2, attempts: 3 },
    );

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(transcribeAudioWithWhisper).not.toHaveBeenCalled();
    expect(fakeDeps.meetingSynthesisPort.synthesizeMeeting).not.toHaveBeenCalled();
    // Checkpoint de inteligência presente: nem o LLM de extração é rechamado.
    expect(extractConversationIntelligence).not.toHaveBeenCalled();
    expect(createInsight).not.toHaveBeenCalled();
    expect(evaluateConversationCoaching).not.toHaveBeenCalled();
    expect(recordCoachingEvaluation).not.toHaveBeenCalled();
    expect(recordDealHealthSnapshot).not.toHaveBeenCalled();
    expect(markReady).toHaveBeenCalledWith('org-1', 'conv-1');
    vi.unstubAllGlobals();
  });

  it('Whisper devolve texto vazio: grava checkpoint de transcrição concluída sem segmentos', async () => {
    getConversationState.mockResolvedValueOnce({
      audioObjectKey: 'audio/real-key.webm',
      audioMimeType: 'audio/webm',
      consentStatus: 'GRANTED',
      status: 'PROCESSING',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        headers: { get: () => null },
        arrayBuffer: async () => new ArrayBuffer(8),
      }),
    );
    transcribeAudioWithWhisper.mockResolvedValueOnce({
      text: '   ',
      durationSeconds: 2,
      segments: [{ start: 0, end: 2, text: '  ' }],
    });

    await runTranscribeConversationJob(
      { conversationId: 'conv-1', organizationId: 'org-1' },
      fakeDeps,
      { attemptsMade: 0, attempts: 3 },
    );

    expect(addTranscriptSegments).not.toHaveBeenCalled();
    expect(updateTranscriptionStatus).toHaveBeenCalledWith(
      'org-1',
      'conv-1',
      expect.objectContaining({ transcriptionCompletedAt: expect.any(Date) }),
    );
    expect(extractConversationIntelligence).not.toHaveBeenCalled();
    expect(markReady).toHaveBeenCalledWith('org-1', 'conv-1');
    vi.unstubAllGlobals();
  });

  it('retry de transcrição vazia já concluída: não baixa nem rechama o Whisper', async () => {
    getConversationState.mockResolvedValueOnce({
      audioObjectKey: 'audio/real-key.webm',
      audioMimeType: 'audio/webm',
      consentStatus: 'GRANTED',
      status: 'PROCESSING',
    });
    getConversationById.mockResolvedValueOnce({
      transcriptSegments: [],
      insights: [],
      transcriptionCompletedAt: new Date('2026-12-17T19:00:00Z'),
    });
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    await runTranscribeConversationJob(
      { conversationId: 'conv-1', organizationId: 'org-1' },
      fakeDeps,
      { attemptsMade: 1, attempts: 3 },
    );

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(transcribeAudioWithWhisper).not.toHaveBeenCalled();
    expect(extractConversationIntelligence).not.toHaveBeenCalled();
    expect(evaluateConversationCoaching).not.toHaveBeenCalled();
    expect(markReady).toHaveBeenCalledWith('org-1', 'conv-1');
    vi.unstubAllGlobals();
  });

  it('segmentos sem checkpoint (áudio trocado) não são reusados: transcreve o áudio novo', async () => {
    getConversationState.mockResolvedValueOnce({
      audioObjectKey: 'audio/novo-key.webm',
      audioMimeType: 'audio/webm',
      consentStatus: 'GRANTED',
      status: 'PROCESSING',
    });
    getConversationById.mockResolvedValueOnce({
      transcriptSegments: [{ text: 'transcrição do áudio antigo' }],
      insights: [],
      transcriptionCompletedAt: null,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        headers: { get: () => '4' },
        arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
      }),
    );
    transcribeAudioWithWhisper.mockResolvedValueOnce({
      text: 'texto do áudio novo',
      segments: [{ start: 0, end: 1, text: 'texto do áudio novo' }],
      durationSeconds: 1,
    });

    fakeDeps.meetingSynthesisPort.synthesizeMeeting.mockResolvedValueOnce({
      sentimentScore: 'Neutro',
    });
    extractConversationIntelligence.mockResolvedValueOnce({
      objections: [],
      competitors: [],
      buyingSignals: [],
      complaints: [],
      promises: [],
      blockers: [],
    });
    evaluateConversationCoaching.mockResolvedValueOnce({ rubric: {}, overallScore: 80 });
    await runTranscribeConversationJob(
      { conversationId: 'conv-1', organizationId: 'org-1' },
      fakeDeps,
      { attemptsMade: 1, attempts: 3 },
    );

    expect(transcribeAudioWithWhisper).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('áudio acima do limite do provedor: falha permanente sem chamar Whisper nem relançar p/ retry', async () => {
    getConversationState.mockResolvedValueOnce({
      audioObjectKey: 'audio/real-key.webm',
      audioMimeType: 'audio/webm',
      consentStatus: 'GRANTED',
      status: 'PROCESSING',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        headers: { get: () => String(26 * 1024 * 1024) },
        arrayBuffer: async () => new ArrayBuffer(8),
      }),
    );

    await runTranscribeConversationJob(
      { conversationId: 'conv-1', organizationId: 'org-1' },
      fakeDeps,
      { attemptsMade: 0, attempts: 3 },
    );

    expect(transcribeAudioWithWhisper).not.toHaveBeenCalled();
    expect(markFailed).toHaveBeenCalledWith('org-1', 'conv-1');
    expect(updateTranscriptionStatus).toHaveBeenCalledWith(
      'org-1',
      'conv-1',
      expect.objectContaining({
        transcriptionError: expect.stringContaining('excede o limite'),
      }),
    );
    vi.unstubAllGlobals();
  });

  it('áudio vazio: falha permanente sem chamar Whisper', async () => {
    getConversationState.mockResolvedValueOnce({
      audioObjectKey: 'audio/real-key.webm',
      audioMimeType: 'audio/webm',
      consentStatus: 'GRANTED',
      status: 'PROCESSING',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        headers: { get: () => null },
        arrayBuffer: async () => new ArrayBuffer(0),
      }),
    );

    await runTranscribeConversationJob(
      { conversationId: 'conv-1', organizationId: 'org-1' },
      fakeDeps,
    );

    expect(transcribeAudioWithWhisper).not.toHaveBeenCalled();
    expect(markFailed).toHaveBeenCalledWith('org-1', 'conv-1');
    vi.unstubAllGlobals();
  });

  it('download sem content-length acima do limite: corta a leitura no teto sem chamar Whisper', async () => {
    getConversationState.mockResolvedValueOnce({
      audioObjectKey: 'audio/real-key.webm',
      audioMimeType: 'audio/webm',
      consentStatus: 'GRANTED',
      status: 'PROCESSING',
    });
    // Corpo em stream maior que o teto de 25 MB, sem header de tamanho: o worker não pode
    // carregar o objeto inteiro em memória para só então descobrir que excede o limite.
    const chunk = new Uint8Array(13 * 1024 * 1024);
    let enqueued = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (enqueued >= 3) {
          controller.close();
          return;
        }
        enqueued += 1;
        controller.enqueue(chunk);
      },
    });
    const arrayBuffer = vi.fn(async () => new ArrayBuffer(0));
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        headers: { get: () => null },
        body,
        arrayBuffer,
      }),
    );

    await runTranscribeConversationJob(
      { conversationId: 'conv-1', organizationId: 'org-1' },
      fakeDeps,
      { attemptsMade: 0, attempts: 3 },
    );

    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(transcribeAudioWithWhisper).not.toHaveBeenCalled();
    expect(markFailed).toHaveBeenCalledWith('org-1', 'conv-1');
    expect(updateTranscriptionStatus).toHaveBeenCalledWith(
      'org-1',
      'conv-1',
      expect.objectContaining({
        transcriptionError: expect.stringContaining('excede o limite'),
      }),
    );
    vi.unstubAllGlobals();
  });

  it.each(['completed', 'failed'] as const)(
    'enqueue com job anterior %s retido: remove o terminal e enfileira de novo',
    async (state) => {
      const remove = vi.fn().mockResolvedValue(undefined);
      const add = vi.fn().mockResolvedValue(undefined);
      const queue = {
        getJob: vi.fn().mockResolvedValue({ getState: async () => state, remove }),
        add,
      };

      await enqueueTranscribeConversationJob(
        { conversationId: 'conv-1', organizationId: 'org-1' },
        queue,
      );

      expect(remove).toHaveBeenCalledTimes(1);
      expect(add).toHaveBeenCalledWith(
        'transcribe-conversation',
        { conversationId: 'conv-1', organizationId: 'org-1' },
        { jobId: 'transcribe-conv-1' },
      );
    },
  );

  it('enqueue com job ativo: deduplica sem remover nem adicionar', async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const add = vi.fn().mockResolvedValue(undefined);
    const queue = {
      getJob: vi.fn().mockResolvedValue({ getState: async () => 'active', remove }),
      add,
    };

    await enqueueTranscribeConversationJob(
      { conversationId: 'conv-1', organizationId: 'org-1' },
      queue,
    );

    expect(remove).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
  });

  it('contagens corrompidas do checkpoint não alimentam o snapshot', async () => {
    getConversationState.mockResolvedValueOnce({
      audioObjectKey: 'audio/real-key.webm', audioMimeType: 'audio/webm',
      consentStatus: 'GRANTED', status: 'PROCESSING', leadId: 'lead-1',
    });
    getConversationById.mockResolvedValueOnce({
      transcriptSegments: [{ text: 'o preço está alto.' }],
      transcriptionCompletedAt: new Date('2026-12-17T19:00:00Z'),
      insights: [
        { type: 'resumo', valueJson: { sentimentScore: 'Negativo' } },
        { type: 'inteligencia_extraida', valueJson: { unresolvedObjectionsCount: -3, buyingSignalsCount: 2.5 } },
      ],
    });
    getCoachingEvaluation.mockResolvedValueOnce({ id: 'coach-1', overallScore: 80 });
    listDealHealthSnapshots.mockResolvedValueOnce([]);
    await runTranscribeConversationJob({ conversationId: 'conv-1', organizationId: 'org-1' }, fakeDeps, { attemptsMade: 2, attempts: 3 });
    expect(recordDealHealthSnapshot).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        factorsJson: expect.objectContaining({ objectionPenalty: 0, buyingSignalBonus: 0 }),
      }),
    );
  });
});
