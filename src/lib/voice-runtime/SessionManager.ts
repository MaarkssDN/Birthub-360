import type { VoiceSession, SessionState, AgentRuntimeConfig, ConversationTurn } from './types.js';
import { observability } from './Observability.js';
import { latencyMonitor } from './LatencyMonitor.js';
import { memoryPipeline } from './MemoryPipeline.js';
import { streamingEngine } from './StreamingEngine.js';
import { audioPipeline } from './AudioPipeline.js';
import { failoverEngine } from './FailoverEngine.js';
import { webhookService } from '../voice-hub/services/webhook.service.js';
import { getAiConsent } from '../voice-hub/services/settingService.js';
import { intentEngine, type IntentAnalysisResult } from './intelligence/IntentEngine.js';
import { postCallFollowupAutomation } from './automation/PostCallFollowupAutomation.js';

// A session with no activity for this long is considered abandoned. Without this, a session that
// never reaches endSession() (dropped WebSocket, crashed client, etc.) lives in `sessions` /
// MemoryPipeline / LatencyMonitor forever — real memory growth for a platform whose own pitch is
// "alto volume" (AGENTS.md §1), and a real cross-request risk: a sessionId that is never expired
// is a sessionId that can still be replayed against handleUserText indefinitely.
const SESSION_IDLE_TTL_MS = 30 * 60 * 1000;
const SESSION_SWEEP_INTERVAL_MS = 5 * 60 * 1000;
// Cap retained turns/intents per session (FIX-REGRESSOES-9, Ester 108).
const MAX_SESSION_TURNS = 200;

// Destino real de um turno de texto. Boolean não bastava: consentimento
// ausente, erro de provider e resposta vazia retornavam o mesmo `true`
// de um turno respondido, e a API declarava success:true com a sessão
// em Error e nenhuma resposta do assistente — sucesso fabricado.
export type VoiceTurnOutcome =
  | 'processed'
  | 'discarded'
  | 'consent_missing'
  | 'empty_response'
  | 'error';

export class SessionManager {
  private sessions: Map<string, VoiceSession> = new Map();
  private sessionCreatedAt: Map<string, number> = new Map();
  private lastActivityAt: Map<string, number> = new Map();
  private startedAt: Map<string, number> = new Map();
  private sessionIntents: Map<string, IntentAnalysisResult[]> = new Map();
  // Config efetiva da sessão (configOverrides já validados no controller):
  // sem reter, só providerLlm/model sobreviviam e fallbacks, providerTts e
  // timeoutMs eram aceitos na API e ignorados na execução — contrato falso.
  private sessionConfigs: Map<string, AgentRuntimeConfig> = new Map();
  private sessionTurnQueues: Map<string, Promise<VoiceTurnOutcome>> = new Map();
  private sessionClosings: Map<string, Promise<void>> = new Map();
  private sweepTimer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    this.sweepTimer = setInterval(() => this.sweepIdleSessions(), SESSION_SWEEP_INTERVAL_MS);
    // Never keep the Node process alive just for this housekeeping timer (matters for tests and
    // for clean shutdown under Cloud Run).
    this.sweepTimer.unref?.();
  }

  private sweepIdleSessions() {
    const now = Date.now();
    for (const [sessionId, lastActivity] of this.lastActivityAt.entries()) {
      if (now - lastActivity > SESSION_IDLE_TTL_MS) {
        observability.logEvent(sessionId, 'SESSION_EXPIRED_IDLE', { idleMs: now - lastActivity });
        // Encerramento é assíncrono (aguarda turno em execução); a varredura
        // não bloqueia nas demais sessões e o fechamento é idempotente.
        void this.endSession(sessionId);
      }
    }
  }

  private touch(sessionId: string) {
    this.lastActivityAt.set(sessionId, Date.now());
  }

  public createSession(
    agentId: string,
    callerId: string,
    config: AgentRuntimeConfig,
    tenantId: string,
  ): VoiceSession {
    // Tenant é a chave de ownership da sessão (consentimento LGPD, webhook
    // pós-chamada e isolamento entre organizações leem session.tenantId):
    // sessão sem tenant real nunca pode nascer, nem com placeholder.
    if (!tenantId || tenantId.trim() === '' || tenantId.trim().length > 200) {
      throw new Error('Tenancy violation: tenantId é obrigatório para iniciar sessão de voz');
    }
    if (!agentId || agentId.trim() === '' || agentId.trim().length > 200) {
      throw new Error('agentId é obrigatório para iniciar sessão de voz');
    }
    if (!callerId || callerId.trim() === '' || callerId.trim().length > 200) {
      throw new Error('callerId é obrigatório para iniciar sessão de voz');
    }

    if (!config || typeof config !== 'object' || typeof config.model !== 'string' || !config.model.trim() || config.model.trim().length > 200 || !Array.isArray(config.fallbacks) || config.fallbacks.length > 10 || config.fallbacks.some((f) => typeof f !== 'string' || !f.trim() || f.trim().length > 100)) {
      throw new Error('config é obrigatória para iniciar sessão de voz');
    }

    // Fail-closed: sessão de voz sem tenant real não existe — sem isto, o
    // placeholder abaixo viraria espaço comum entre organizações.
    if (!tenantId?.trim()) {
      throw new Error('tenantId é obrigatório para criar sessão de voz.');
    const sessionId = `sess_${crypto.randomUUID()}`;

    const session: VoiceSession = {
      sessionId,
      agentId: agentId.trim(),
      tenantId: tenantId.trim(),
      workspaceId: 'ws_default',
      // organizationId é o tenant real da sessão, nunca um placeholder
      // compartilhado ('org_default') entre organizações.
      organizationId: tenantId,
      projectId: 'proj_default',
      callerId: callerId.trim(),
      channel: 'web',
      provider: config.providerLlm,
      status: 'Idle',
      durationMs: 0,
      latencyMs: 0,
      model: config.model,
      language: 'pt-BR',
      region: 'sa-east-1',
      history: [],
      events: [],
    };

    this.sessions.set(sessionId, session);
    this.sessionConfigs.set(sessionId, { ...config, fallbacks: [...config.fallbacks] });
    // Timestamp real de criação: é a origem da duração reportada no
    // encerramento/webhook. Sem ele, durationMs ficava no 0 inicial para
    // sempre — duração fabricada/zerada de uma chamada real.
    this.sessionCreatedAt.set(sessionId, Date.now());
    this.startedAt.set(sessionId, Date.now());
    this.touch(sessionId);

    // Initialize pipelines
    latencyMonitor.initialize(sessionId);
    memoryPipeline.initialize(sessionId);
    streamingEngine.createSessionStreams(sessionId, undefined);

    observability.logEvent(sessionId, 'SESSION_CREATED', {
      agentId: session.agentId,
      callerId: session.callerId,
      tenantId: session.tenantId,
    });

    return session;
  }

  /** silenceThresholdMs da config: silêncio além do limiar desde a última atividade. */
  public isSilenceExceeded(sessionId: string, nowMs = Date.now()): boolean {
    const threshold = this.sessionConfigs.get(sessionId)?.silenceThresholdMs;
    const last = this.lastActivityAt.get(sessionId);
    if (!Number.isFinite(threshold) || threshold === undefined || last === undefined) return false;
    return nowMs - last > Math.max(0, Math.min(10_000, threshold));
  }

  /** providerStt da config, saneado; ausente/inválido cai no padrão whisper. */
  public getSttProvider(sessionId: string): string {
    const value = this.sessionConfigs.get(sessionId)?.providerStt;
    return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 100
      ? value.trim()
      : 'whisper';
  }

  public updateState(sessionId: string, state: SessionState) {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    session.status = state;
    observability.logEvent(sessionId, 'STATE_CHANGED', { state });
  }

  public async startSession(sessionId: string) {
    // Sem esta checagem, startSession de um id inexistente resolvia em
    // silêncio (updateState é no-op) e o chamador declarava a sessão
    // Listening — estado fabricado para um canal que nunca existiu.
    if (!this.sessions.has(sessionId)) {
      throw new Error(`Sessão de voz não encontrada: ${sessionId}`);
    }
    this.touch(sessionId);
    // Verdade de estado: aqui ainda não há transporte VoIP/WebRTC conectado
    // (nenhuma sinalização é feita neste método), então declarar Listening
    // fabricaria um canal de áudio inexistente. A sessão fica Connecting
    // até o transporte real confirmar via markTransportConnected().
    this.updateState(sessionId, 'Connecting');
    observability.logEvent(sessionId, 'SESSION_AWAITING_TRANSPORT', {
      channel: this.sessions.get(sessionId)?.channel,
    });
  }

  // Única transição para Listening: chamada pelo transporte (VoIP/WebRTC)
  // quando a conexão de mídia é de fato estabelecida.
  public markTransportConnected(sessionId: string) {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error(`Sessão de voz não encontrada: ${sessionId}`);
    }
    this.touch(sessionId);
    this.updateState(sessionId, 'Listening');
  }

  public async processUserAudio(sessionId: string, rawAudio: ArrayBuffer): Promise<boolean> {
    const session = this.sessions.get(sessionId);
    if (!session || session.status === 'Finished' || session.status === 'Error') return false;
    // streamingEnabled da config era aceito e ignorado: desligado, o
    // áudio não entra no pipeline de streaming.
    if (this.sessionConfigs.get(sessionId)?.streamingEnabled === false) return false;
    // bargeInEnabled desligado: áudio do usuário não interrompe a fala do agente.
    if (this.sessionConfigs.get(sessionId)?.bargeInEnabled === false && session.status === 'Speaking') return false;
    if (!sessionId?.trim() || sessionId.length > 200 || !rawAudio || rawAudio.byteLength === 0 || rawAudio.byteLength > 1_048_576) return false;
    this.touch(sessionId);

    const chunk = audioPipeline.processInputChunk(sessionId, rawAudio);
    streamingEngine.writeInput(sessionId, chunk);
    return true;
  }

  // Retorna o destino real do turno (ver VoiceTurnOutcome): só
  // 'processed' é sucesso declarável pelo chamador. Descartado em
  // encerramento, sem consentimento, resposta vazia e erro de provider
  // são desfechos distintos, registrados no histórico/estado.
  public async handleUserText(sessionId: string, text: string): Promise<VoiceTurnOutcome> {
    // Sessão em encerramento não aceita turno novo: ele só concluiria
    // depois do webhook call.completed, divergindo do declarado.
    if (!this.sessions.has(sessionId) || this.sessionClosings.has(sessionId) || typeof text !== 'string' || text.trim().length === 0 || text.length > 4000) return 'discarded';
    this.touch(sessionId);

    // Fila serializada por sessão: dois turnos simultâneos (retry do
    // cliente, mensagem duplicada do canal, barge-in de texto) rodavam em
    // paralelo no LLM/TTS, intercalando o histórico como
    // user/user/assistant/assistant e deixando o estado final por conta de
    // quem terminasse por último. Um turno por vez, na ordem de chegada;
    // sessões diferentes seguem em paralelo.
    const previous =
      this.sessionTurnQueues.get(sessionId) ?? Promise.resolve<VoiceTurnOutcome>('discarded');
    const run = previous.then(() => this.processUserTextTurn(sessionId, text));
    // A cadeia nunca rejeita para o próximo turno: erro de um turno não
    // pode travar os seguintes nem virar unhandled rejection na fila.
    const queued = run.catch((): VoiceTurnOutcome => 'error');
    this.sessionTurnQueues.set(sessionId, queued);
    try {
      return await run;
    } catch {
      // Falha fora do try do turno (ex.: pipeline de memória/intenção):
      // desfecho de erro declarado, não exceção crua para o chamador.
      return 'error';
    } finally {
      if (this.sessionTurnQueues.get(sessionId) === queued) {
        this.sessionTurnQueues.delete(sessionId);
      }
    }
  }

  // Timeout real por chamada de provider: timeoutMs da config era aceito e
  // nunca aplicado, então um provider travado segurava o turno (e a fila
  // serial da sessão) por tempo indeterminado. Estourar vira erro da
  // tentativa e o FailoverEngine segue para o próximo da cadeia.
  private async withProviderTimeout<T>(
    operationName: string,
    timeoutMs: number,
    operation: () => Promise<T>,
  ): Promise<T> {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return operation();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`${operationName} excedeu timeoutMs=${timeoutMs}`)),
            timeoutMs,
          );
          timer.unref?.();
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // retryCount da config era aceito e sem consumo: cada provider da cadeia
  // ganha retryCount novas tentativas (timeout por tentativa) antes de o
  // FailoverEngine seguir para o próximo.
  private async withProviderRetry<T>(
    operationName: string,
    config: { timeoutMs?: number; retryCount?: number } | undefined,
    operation: () => Promise<T>,
  ): Promise<T> {
    const retries = Number.isInteger(config?.retryCount)
      ? Math.min(Math.max(config?.retryCount ?? 0, 0), 10)
      : 0;
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await this.withProviderTimeout(operationName, config?.timeoutMs ?? 0, operation);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  }

  private async processUserTextTurn(sessionId: string, text: string): Promise<VoiceTurnOutcome> {
    const session = this.sessions.get(sessionId);
    // Sessão encerrada (ou em encerramento) enquanto o turno aguardava na
    // fila: não processar (sem custo de LLM/TTS) nem ressuscitar
    // estado/histórico de uma chamada que já teve webhook call.completed
    // despachado. O turno que já estava em execução quando o encerramento
    // foi pedido não passa por aqui de novo — ele conclui e o fechamento
    // aguarda por ele (ver endSession).
    if (!session || this.sessionClosings.has(sessionId)) return 'discarded';
    this.touch(sessionId);
    const config = this.sessionConfigs.get(sessionId);

    // Estado de repouso honesto ao fim do turno: Listening só se o
    // transporte já tinha sido confirmado (markTransportConnected).
    // Interagir por texto não conecta mídia — voltar para Listening aqui
    // fabricaria o canal que startSession se recusa a declarar.
    const restingState: SessionState =
      session.status === 'Listening'
        ? 'Listening'
        : session.status === 'Idle'
          ? 'Idle'
          : 'Connecting';

    this.updateState(sessionId, 'Thinking');

    const turn: ConversationTurn = {
      id: crypto.randomUUID(),
      role: 'user',
      content: text,
      timestamp: Date.now(),
    };

    memoryPipeline.addTurn(sessionId, turn);
    // session.history was never appended: intent analysis, post-call follow-up and the
    // call.completed webhook always saw an empty history (FIX-REGRESSOES-9).
    session.history.push(turn);
    if (session.history.length > MAX_SESSION_TURNS) {
      session.history.splice(0, session.history.length - MAX_SESSION_TURNS);
    }

    // Real-time intent detection during WebRTC/Whisper audio stream
    const intentResult = intentEngine.analyzeIntent(sessionId, text, session.history);
    const intents = this.sessionIntents.get(sessionId) || [];
    intents.push(intentResult);
    if (intents.length > MAX_SESSION_TURNS) {
      intents.splice(0, intents.length - MAX_SESSION_TURNS);
    }
    this.sessionIntents.set(sessionId, intents);

    // session.history é o histórico devolvido pela API e pelo webhook
    // call.completed: sem registrar os turnos aqui, ele era sempre []
    // mesmo após conversa real (só a MemoryPipeline recebia os turnos).
    session.history.push(turn);

    // Context & RAG would happen here
    const context = memoryPipeline.getContext(sessionId);

    // Span currently open in this turn, so the catch can close it as FAILED instead of
    // leaking it until TTL with no latency/failure event (Ester 108 frente 5).
    let activeSpan: { id: string; failedType: string } | undefined;
    try {
      // AI consent check (LGPD, AGENTS.md bloqueador #8) — the contact's utterance and the
      // session's conversational context are personal/contact data. Never let them reach any
      // external LLM/TTS provider (including the "guaranteed" GoogleGemini fallback) for a
      // tenant that has not registered consent.
      const consent = await getAiConsent(session.tenantId);
      if (!consent.granted) {
        observability.logEvent(sessionId, 'AI_CONSENT_MISSING', { tenantId: session.tenantId });
        this.updateState(sessionId, 'Error');
        return 'consent_missing';
      }

      // Unique span per turn (Ester 108 frente 4): fixed per-session ids collide
      // when turns overlap, losing completion events/latency.
      const llmSpanId = `llm-${sessionId}-${crypto.randomUUID()}`;
      observability.startSpan(llmSpanId);
      activeSpan = { id: llmSpanId, failedType: 'LLM_FAILED' };

      const {
        result: response,
        providerUsed: llmProviderUsed,
        usedFallback: llmUsedFallback,
      } = await failoverEngine.executeWithFailover(
        sessionId,
        'GenerateResponse',
        session.provider,
        'LLM',
        // Fallbacks da config da sessão primeiro; 'GoogleGemini' sempre o
        // último elo — fallback garantido (AGENTS.md bloqueador #6).
        // Deduplicado no FailoverEngine se já estiver na config.
        [...(config?.fallbacks ?? []), 'GoogleGemini'],
        async (provider) =>
          this.withProviderRetry('GenerateResponse', config, () => provider.process(text, context, { temperature: config?.temperature })),
        session.tenantId,
      );

      latencyMonitor.recordProviderUsed(sessionId, 'llm', llmProviderUsed, llmUsedFallback);
      const latency = observability.endSpan(llmSpanId, sessionId, 'LLM_COMPLETED', {
        providerUsed: llmProviderUsed,
        usedFallback: llmUsedFallback,
      });
      activeSpan = undefined;
      // !== undefined, not truthiness: a 0ms turn is a real measurement and must
      // overwrite the previous turn's stale value (Ester 108, lote 43).
      if (latency !== undefined) latencyMonitor.recordMetric(sessionId, 'llmMs', latency);

      // Handle Tools if LLM returned tool calls
      if (response.text) {
        this.updateState(sessionId, 'Speaking');

        const responseText = response.text;

        const assistantTurn: ConversationTurn = {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: responseText,
          timestamp: Date.now(),
        };

        memoryPipeline.addTurn(sessionId, assistantTurn);
        session.history.push(assistantTurn);
        if (session.history.length > MAX_SESSION_TURNS) {
          session.history.splice(0, session.history.length - MAX_SESSION_TURNS);
        }

        // TTS processing
        const ttsSpanId = `tts-${sessionId}-${crypto.randomUUID()}`;
        observability.startSpan(ttsSpanId);
        activeSpan = { id: ttsSpanId, failedType: 'TTS_FAILED' };
        const {
          result: ttsResponse,
          providerUsed: ttsProviderUsed,
          usedFallback: ttsUsedFallback,
        } = await failoverEngine.executeWithFailover(
          sessionId,
          'TextToSpeech',
          config?.providerTts ?? 'Voicebox',
          'TTS',
          ['ElevenLabs'], // 'Deepgram' was never a registered provider — a phantom fallback id.
          async (provider) =>
            this.withProviderRetry('TextToSpeech', config, () => provider.process(responseText, null, { speed: config?.speed })),
          session.tenantId,
        );
        latencyMonitor.recordProviderUsed(sessionId, 'tts', ttsProviderUsed, ttsUsedFallback);
        const ttsLatency = observability.endSpan(ttsSpanId, sessionId, 'TTS_COMPLETED', {
          providerUsed: ttsProviderUsed,
          usedFallback: ttsUsedFallback,
        });
        activeSpan = undefined;
        if (ttsLatency !== undefined) latencyMonitor.recordMetric(sessionId, 'ttsMs', ttsLatency);

        if (ttsResponse.audio) {
          streamingEngine.writeOutput(sessionId, ttsResponse.audio);
        }
      }

      if (!response.text) {
        // Provider respondeu sem texto: nenhum turno do assistente
        // entrou na conversa. Declarar sucesso aqui fabricaria uma
        // resposta que o cliente nunca recebeu.
        observability.logEvent(sessionId, 'EMPTY_PROVIDER_RESPONSE', {
          providerUsed: llmProviderUsed,
        });
        this.updateState(sessionId, 'Error');
        return 'empty_response';
      }

      this.updateState(sessionId, restingState);
      return 'processed';
    } catch (error: unknown) {
      this.updateState(sessionId, 'Error');
      const message = error instanceof Error ? error.message : String(error);
      if (activeSpan) {
        observability.endSpan(activeSpan.id, sessionId, activeSpan.failedType, { error: message });
      }
      observability.logEvent(sessionId, 'SESSION_ERROR', { error: message });
      return 'error';
    }
  }

  public endSession(sessionId: string): Promise<void> {
    // Idempotente: encerramentos concorrentes (handler HTTP + varredura de
    // ociosas) compartilham o mesmo fechamento — um único webhook.
    const closing = this.sessionClosings.get(sessionId);
    if (closing) return closing;

    const promise = (async () => {
      // Turno já em execução conclui antes do fechamento: encerrar no
      // meio dele despachava call.completed com histórico/duração
      // parciais e o turno terminava depois sobre o objeto desanexado,
      // divergindo do que o webhook declarou. Turnos ainda enfileirados
      // são descartados ao ver o encerramento (processUserTextTurn), então
      // aguardar a fila só espera o turno em curso — nenhum chamador de
      // endSession roda dentro de um turno, sem deadlock.
      await this.sessionTurnQueues.get(sessionId);
      this.finalizeSession(sessionId);
    })();
    this.sessionClosings.set(sessionId, promise);
    return promise;
  }

  private finalizeSession(sessionId: string) {
    const session = this.sessions.get(sessionId);
    const intents = this.sessionIntents.get(sessionId) || [];
    this.updateState(sessionId, 'Finished');
    streamingEngine.cleanup(sessionId);

    observability.logEvent(sessionId, 'SESSION_ENDED');

    // Duração real da sessão (criação → encerramento). Sem timestamp de
    // criação válido não se fabrica número: o webhook recebe null em vez
    // do 0 que mascarava chamada real como instantânea.
    const createdAt = this.sessionCreatedAt.get(sessionId);
    const durationMs =
      createdAt !== undefined && Number.isFinite(createdAt)
        ? Math.max(0, Date.now() - createdAt)
        : null;
    if (session && durationMs !== null) {
      session.durationMs = durationMs;
    }

    if (session) {
      // durationMs/latencyMs were never computed: webhook and follow-up always got 0.
      const startedAt = this.startedAt.get(sessionId);
      if (startedAt !== undefined) session.durationMs = Math.max(0, Date.now() - startedAt);
      session.latencyMs = latencyMonitor.getMetrics(sessionId)?.totalMs ?? 0;
      // Automação pós-chamada (follow-ups) com base na intenção e histórico
      void postCallFollowupAutomation.processSession(session, intents).catch((err: unknown) => {
        observability.logEvent(sessionId, 'POST_CALL_FOLLOWUP_ERROR', { error: String(err) });
      });

      // `webhookService.dispatch` is tenant-scoped. The legacy organizationId/workspaceId/projectId
      // fields are placeholders and must never be used as an ownership key for external delivery.
      webhookService
        .dispatch(session.tenantId, 'call.completed', {
          sessionId,
          durationMs,
          agentId: session.agentId,
          history: session.history,
          detectedIntents: intents,
        })
        .catch((err: unknown) => {
          observability.logEvent(sessionId, 'WEBHOOK_DISPATCH_ERROR', { error: String(err) });
        });
    }

    // Release all per-session state.
    memoryPipeline.clear(sessionId);
    latencyMonitor.clear(sessionId);
    this.sessions.delete(sessionId);
    this.sessionCreatedAt.delete(sessionId);
    this.startedAt.delete(sessionId);
    this.lastActivityAt.delete(sessionId);
    this.sessionIntents.delete(sessionId);
    this.sessionConfigs.delete(sessionId);
    this.sessionTurnQueues.delete(sessionId);
    this.sessionClosings.delete(sessionId);
  }

  public getSession(sessionId: string) {
    return this.sessions.get(sessionId);
  }

  public getSessionIntents(sessionId: string): IntentAnalysisResult[] {
    return this.sessionIntents.get(sessionId) || [];
  }
}

export const sessionManager = new SessionManager();
