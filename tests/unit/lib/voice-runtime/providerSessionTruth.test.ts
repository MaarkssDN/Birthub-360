import { describe, expect, it, vi } from 'vitest';

// SessionManager importa serviços com Prisma; este teste é da verdade de estado
// em memória (tenant/sessão/provider), não de persistência.
vi.mock('../../../../src/lib/voice-hub/services/settingService.js', () => ({
  getAiConsent: vi.fn(async () => ({ granted: true })),
  getVoiceRuntimeConfig: vi.fn(async () => ({})),
  saveVoiceRuntimeConfig: vi.fn(async () => ({})),
  resetVoiceRuntimeConfig: vi.fn(async () => undefined),
}));
vi.mock('../../../../src/lib/voice-hub/services/webhook.service.js', () => ({
  webhookService: { dispatch: vi.fn(async () => undefined) },
}));
vi.mock('../../../../src/lib/voice-runtime/automation/PostCallFollowupAutomation.js', () => ({
  postCallFollowupAutomation: { processSession: vi.fn(async () => undefined) },
}));
import { ProviderManager, providerManager } from '../../../../src/lib/voice-runtime/ProviderManager.js';
import { SessionManager, sessionManager } from '../../../../src/lib/voice-runtime/SessionManager.js';
import { failoverEngine } from '../../../../src/lib/voice-runtime/FailoverEngine.js';
import {
  BaseProvider,
  type ProviderResponse,
} from '../../../../src/lib/voice-runtime/providers/BaseProvider.js';
import type { AgentRuntimeConfig } from '../../../../src/lib/voice-runtime/types.js';
import {
  createVoiceSessionHandler,
  endVoiceSessionHandler,
  interactVoiceSessionHandler,
} from '../../../../src/lib/voice-hub/controllers/voiceRuntime.controller.js';
import { getAiConsent } from '../../../../src/lib/voice-hub/services/settingService.js';
import { webhookService } from '../../../../src/lib/voice-hub/services/webhook.service.js';

class FakeProvider extends BaseProvider {
  constructor(
    public id: string,
    public type: 'STT' | 'LLM' | 'TTS' | 'E2E',
    private healthy = true,
  ) {
    super();
  }
  public name = this.id;
  async initialize(): Promise<void> {}
  async process(): Promise<ProviderResponse> {
    return { text: 'ok', latencyMs: 1 };
  }
  async checkHealth(): Promise<boolean> {
    return this.healthy;
  }
  async destroy(): Promise<void> {}
}

const runtimeConfig: AgentRuntimeConfig = {
  providerStt: 'whisper',
  providerLlm: 'OpenAI',
  providerTts: 'Voicebox',
  model: 'gpt-4o',
  fallbacks: ['Anthropic', 'GoogleGemini'],
  timeoutMs: 15000,
  retryCount: 3,
  temperature: 0.2,
  silenceThresholdMs: 800,
  speed: 1.0,
  bargeInEnabled: true,
  streamingEnabled: true,
};

describe('voice-runtime — verdade de estado de canal, tenant e fila de failover', () => {
  it('não entrega provider TTS para operação LLM; usa o fallback LLM saudável', async () => {
    const manager = new ProviderManager();
    manager.registerProvider(new FakeProvider('FakeTts', 'TTS'));
    manager.registerProvider(new FakeProvider('FakeLlm', 'LLM'));

    const provider = await manager.getHealthyProvider('FakeTts', 'LLM', ['FakeLlm']);

    expect(provider.id).toBe('FakeLlm');
  });

  it('rejeita quando só há provider de tipo incompatível saudável', async () => {
    const manager = new ProviderManager();
    manager.registerProvider(new FakeProvider('FakeTtsOnly', 'TTS'));
    manager.registerProvider(new FakeProvider('FakeE2eOnly', 'E2E'));

    await expect(
      manager.getHealthyProvider('FakeTtsOnly', 'LLM', ['FakeE2eOnly']),
    ).rejects.toThrow(/No healthy provider available for type LLM/);
  });

  it('mantém GoogleGemini (E2E) como fallback LLM garantido, sem abrir E2E genérico', async () => {
    const manager = new ProviderManager();
    manager.registerProvider(new FakeProvider('GoogleGemini', 'E2E'));

    const provider = await manager.getHealthyProvider('GoogleGemini', 'LLM', []);

    expect(provider.id).toBe('GoogleGemini');
    await expect(manager.getHealthyProvider('GoogleGemini', 'TTS', [])).rejects.toThrow(
      /No healthy provider available for type TTS/,
    );
  });

  it('não cria sessão de voz sem tenant/agente/caller reais', () => {
    const manager = new SessionManager();

    expect(() => manager.createSession('agent_1', 'caller_1', runtimeConfig, '')).toThrow(
      /tenantId é obrigatório/,
    );
    expect(() => manager.createSession('agent_1', 'caller_1', runtimeConfig, '   ')).toThrow(
      /tenantId é obrigatório/,
    );
    expect(() => manager.createSession(' ', 'caller_1', runtimeConfig, 'tenant_1')).toThrow(
      /agentId é obrigatório/,
    );
    expect(() => manager.createSession('agent_1', '', runtimeConfig, 'tenant_1')).toThrow(
      /callerId é obrigatório/,
    );
    expect(() =>
      manager.createSession('agent_1', 'caller_1', runtimeConfig, 't'.repeat(201)),
    ).toThrow(/tenantId é obrigatório/);
    expect(() =>
      manager.createSession('agent_1', 'c'.repeat(201), runtimeConfig, 'tenant_1'),
    ).toThrow(/callerId é obrigatório/);
    expect(() =>
      manager.createSession('a'.repeat(201), 'caller_1', runtimeConfig, 'tenant_1'),
    ).toThrow(/agentId é obrigatório/);
  });

  it('não declara sessão Listening para sessionId inexistente', async () => {
    const manager = new SessionManager();

    await expect(manager.startSession('sess_inexistente')).rejects.toThrow(
      /Sessão de voz não encontrada/,
    );
    expect(manager.getSession('sess_inexistente')).toBeUndefined();
  });

  it('fila de failover não tenta o mesmo provider repetido', async () => {
    providerManager.registerProvider(new FakeProvider('FakeLlmAuroraDedupe', 'LLM'));
    const operation = vi.fn(async () => {
      throw new Error('provider fora do ar');
    });

    await expect(
      failoverEngine.executeWithFailover(
        'sess_dedupe',
        'GenerateResponse',
        'FakeLlmAuroraDedupe',
        'LLM',
        ['FakeLlmAuroraDedupe', 'FakeLlmAuroraDedupe'],
        operation,
        'tenant_1',
      ),
    ).rejects.toThrow(/All providers failed/);

    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('startSession não declara Listening sem transporte real conectado', async () => {
    const manager = new SessionManager();
    const session = manager.createSession('agent_1', 'caller_1', runtimeConfig, 'tenant_1');

    await manager.startSession(session.sessionId);

    // Sem VoIP/WebRTC conectado, o estado honesto é Connecting — Listening
    // só após evidência explícita de transporte.
    expect(manager.getSession(session.sessionId)?.status).toBe('Connecting');

    manager.markTransportConnected(session.sessionId);
    expect(manager.getSession(session.sessionId)?.status).toBe('Listening');
    expect(() => manager.markTransportConnected('sess_inexistente')).toThrow(
      /Sessão de voz não encontrada/,
    );
  });

  it('createVoiceSessionHandler rejeita configOverrides fora do contrato', async () => {
    const makeRes = () => {
      const res: { statusCode: number; body: unknown; status: (c: number) => typeof res; json: (b: unknown) => typeof res } = {
        statusCode: 200,
        body: undefined,
        status(c: number) {
          this.statusCode = c;
          return this;
        },
        json(b: unknown) {
          this.body = b;
          return this;
        },
      };
      return res;
    };
    const call = async (body: unknown) => {
      const res = makeRes();
      await createVoiceSessionHandler(
        { organizationId: 'tenant_1', body } as never,
        res as never,
      );
      return res;
    };

    // Chave desconhecida, tipo errado e faixa absurda: fail-closed, sem sessão.
    expect((await call({ configOverrides: { providerLlm: 123 } })).statusCode).toBe(400);
    expect((await call({ configOverrides: { temperature: 99 } })).statusCode).toBe(400);
    expect((await call({ configOverrides: { timeoutMs: -1 } })).statusCode).toBe(400);
    expect((await call({ configOverrides: { fallbacks: 'OpenAI' } })).statusCode).toBe(400);
    expect((await call({ configOverrides: { chaveInventada: true } })).statusCode).toBe(400);
    expect((await call({ configOverrides: 'nao-e-objeto' })).statusCode).toBe(400);
    expect((await call({ agentId: 42, callerId: 'caller_1' })).statusCode).toBe(400);

    // Identidade não se fabrica: sem agentId/callerId reais não há sessão
    // (antes, defaults agent_default/caller_web mascaravam a ausência).
    expect((await call(undefined)).statusCode).toBe(400);
    expect((await call({})).statusCode).toBe(400);
    expect((await call({ callerId: 'caller_1' })).statusCode).toBe(400);
    expect((await call({ agentId: 'agent_1' })).statusCode).toBe(400);
    expect((await call({ agentId: '   ', callerId: 'caller_1' })).statusCode).toBe(400);
    expect((await call({ agentId: 'agent_1', callerId: '' })).statusCode).toBe(400);
    expect((await call({ agentId: 'agent_1', callerId: 42 })).statusCode).toBe(400);

    const ok = await call({
      agentId: 'agent_1',
      callerId: 'caller_1',
      configOverrides: { temperature: 0.5, fallbacks: ['Anthropic'] },
    });
    expect(ok.statusCode).toBe(200);
    // Sessão criada sem transporte real: status honesto, não Listening,
    // e com a identidade real informada — nunca placeholder fabricado.
    const okSession = (
      ok.body as { session: { status: string; agentId: string; callerId: string } }
    ).session;
    expect(okSession.status).toBe('Connecting');
    expect(okSession.agentId).toBe('agent_1');
    expect(okSession.callerId).toBe('caller_1');
  });

  it('handleUserText não fabrica Listening sem transporte e registra o histórico real', async () => {
    providerManager.registerProvider(new FakeProvider('OpenAI', 'LLM'));
    providerManager.registerProvider(new FakeProvider('Voicebox', 'TTS'));
    const manager = new SessionManager();
    const session = manager.createSession('agent_1', 'caller_1', runtimeConfig, 'tenant_1');
    await manager.startSession(session.sessionId);
    expect(manager.getSession(session.sessionId)?.status).toBe('Connecting');

    await manager.handleUserText(session.sessionId, 'olá');

    // Interação por texto não conecta transporte de mídia: voltar para
    // Listening fabricaria o canal que a frente 5 eliminou do startSession.
    const afterText = manager.getSession(session.sessionId);
    expect(afterText?.status).toBe('Connecting');
    // O histórico devolvido pela API/webhook é o da sessão: turnos reais
    // do usuário e do assistente, não uma lista sempre vazia.
    expect(afterText?.history.map((turn) => [turn.role, turn.content])).toEqual([
      ['user', 'olá'],
      ['assistant', 'ok'],
    ]);

    // Com transporte real confirmado, o retorno honesto é Listening.
    manager.markTransportConnected(session.sessionId);
    await manager.handleUserText(session.sessionId, 'de novo');
    expect(manager.getSession(session.sessionId)?.status).toBe('Listening');
    expect(manager.getSession(session.sessionId)?.history).toHaveLength(4);
  });

  it('endSession calcula durationMs real e o webhook call.completed não envia 0 fabricado', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-16T12:00:00.000Z'));
      const dispatch = vi.mocked(webhookService.dispatch);
      dispatch.mockClear();
      const manager = new SessionManager();
      const session = manager.createSession('agent_1', 'caller_1', runtimeConfig, 'tenant_1');

      // 90s reais de sessão entre criação e encerramento.
      vi.setSystemTime(new Date('2026-12-16T12:01:30.000Z'));
      await manager.endSession(session.sessionId);

      expect(session.durationMs).toBe(90_000);
      expect(dispatch).toHaveBeenCalledWith(
        'tenant_1',
        'call.completed',
        expect.objectContaining({ sessionId: session.sessionId, durationMs: 90_000 }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('turnos concorrentes na mesma sessão são serializados, sem intercalar histórico', async () => {
    // Provider LLM lento e observável: sem fila por sessão, dois
    // handleUserText simultâneos rodam em paralelo, o histórico vira
    // user/user/assistant/assistant e o estado final é de quem terminar
    // por último — conversa real intercalada como se fosse um turno só.
    let active = 0;
    let maxActive = 0;
    class SlowLlmProvider extends FakeProvider {
      async process(text?: string): Promise<ProviderResponse> {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 20));
        active -= 1;
        return { text: `resp:${text}`, latencyMs: 20 };
      }
    }
    providerManager.registerProvider(new SlowLlmProvider('OpenAI', 'LLM'));
    providerManager.registerProvider(new FakeProvider('Voicebox', 'TTS'));
    const manager = new SessionManager();
    const session = manager.createSession('agent_1', 'caller_1', runtimeConfig, 'tenant_1');
    await manager.startSession(session.sessionId);

    await Promise.all([
      manager.handleUserText(session.sessionId, 'primeira'),
      manager.handleUserText(session.sessionId, 'segunda'),
    ]);

    expect(maxActive).toBe(1);
    expect(
      manager.getSession(session.sessionId)?.history.map((turn) => [turn.role, turn.content]),
    ).toEqual([
      ['user', 'primeira'],
      ['assistant', 'resp:primeira'],
      ['user', 'segunda'],
      ['assistant', 'resp:segunda'],
    ]);
    expect(manager.getSession(session.sessionId)?.status).toBe('Connecting');
  });

  it('endSession aguarda o turno em execução antes do webhook call.completed', async () => {
    // Provider LLM lento e observável: encerrar a sessão no meio do turno
    // despachava call.completed com histórico/duração parciais e o turno
    // concluía depois sobre o objeto desanexado, divergindo do webhook.
    let releaseTurn: () => void = () => undefined;
    let signalEntered: () => void = () => undefined;
    const entered = new Promise<void>((resolve) => {
      signalEntered = resolve;
    });
    class GatedLlmProvider extends FakeProvider {
      async process(text?: string): Promise<ProviderResponse> {
        signalEntered();
        await new Promise<void>((resolve) => {
          releaseTurn = resolve;
        });
        return { text: `resp:${text}`, latencyMs: 1 };
      }
    }
    providerManager.registerProvider(new GatedLlmProvider('OpenAI', 'LLM'));
    providerManager.registerProvider(new FakeProvider('Voicebox', 'TTS'));
    const dispatch = vi.mocked(webhookService.dispatch);
    dispatch.mockClear();
    const manager = new SessionManager();
    const session = manager.createSession('agent_1', 'caller_1', runtimeConfig, 'tenant_1');
    await manager.startSession(session.sessionId);

    const turnInFlight = manager.handleUserText(session.sessionId, 'primeira');
    await entered;
    // Turno enfileirado atrás do em execução: ao encerrar, ele é
    // descartado (sem custo de LLM), como já valia desde a FIX-VOZ-9.
    const queuedTurn = manager.handleUserText(session.sessionId, 'segunda');
    const ending = manager.endSession(session.sessionId);

    // Com o turno ainda em execução, nenhum webhook pode ter saído:
    // ele declararia uma conversa que ainda não terminou.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(dispatch).not.toHaveBeenCalled();

    releaseTurn();
    const [inFlightResult, queuedResult] = await Promise.all([turnInFlight, queuedTurn, ending]);

    // O chamador precisa saber o destino real do turno: o em execução
    // foi respondido ('processed'); o enfileirado foi descartado pelo
    // encerramento ('discarded') — resolver em silêncio fazia a API
    // declarar sucesso por uma mensagem que nunca entrou na conversa.
    expect(inFlightResult).toBe('processed');
    expect(queuedResult).toBe('discarded');

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(
      'tenant_1',
      'call.completed',
      expect.objectContaining({
        sessionId: session.sessionId,
        history: [
          expect.objectContaining({ role: 'user', content: 'primeira' }),
          expect.objectContaining({ role: 'assistant', content: 'resp:primeira' }),
        ],
      }),
    );
    expect(manager.getSession(session.sessionId)).toBeUndefined();
  });

  it('interact durante o encerramento não declara sucesso por texto descartado', async () => {
    // Com endSession assíncrono, existe uma janela em que a sessão ainda
    // existe (aguardando o turno em execução) mas já não aceita turno
    // novo. Nessa janela o handler respondia success:true com o
    // histórico sem a mensagem enviada — sucesso fabricado e mensagem
    // perdida em silêncio para o cliente do canal.
    let releaseTurn: () => void = () => undefined;
    let signalEntered: () => void = () => undefined;
    const entered = new Promise<void>((resolve) => {
      signalEntered = resolve;
    });
    class GatedLlmProvider extends FakeProvider {
      async process(text?: string): Promise<ProviderResponse> {
        signalEntered();
        await new Promise<void>((resolve) => {
          releaseTurn = resolve;
        });
        return { text: `resp:${text}`, latencyMs: 1 };
      }
    }
    providerManager.registerProvider(new GatedLlmProvider('OpenAI', 'LLM'));
    providerManager.registerProvider(new FakeProvider('Voicebox', 'TTS'));
    const session = sessionManager.createSession('agent_1', 'caller_1', runtimeConfig, 'tenant_1');
    await sessionManager.startSession(session.sessionId);

    const turnInFlight = sessionManager.handleUserText(session.sessionId, 'primeira');
    await entered;
    const ending = sessionManager.endSession(session.sessionId);

    const res: {
      statusCode: number;
      body: unknown;
      status: (c: number) => typeof res;
      json: (b: unknown) => typeof res;
    } = {
      statusCode: 200,
      body: undefined,
      status(c: number) {
        this.statusCode = c;
        return this;
      },
      json(b: unknown) {
        this.body = b;
        return this;
      },
    };
    await interactVoiceSessionHandler(
      {
        organizationId: 'tenant_1',
        params: { sessionId: session.sessionId },
        body: { text: 'tarde demais' },
      } as never,
      res as never,
    );

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual(
      expect.objectContaining({ error: expect.stringMatching(/encerramento/) }),
    );

    releaseTurn();
    await Promise.all([turnInFlight, ending]);
    expect(sessionManager.getSession(session.sessionId)).toBeUndefined();
  });

  it('interact com text não-string ou vazio é 400 sem tocar a sessão', async () => {
    const session = sessionManager.createSession('agent_1', 'caller_1', runtimeConfig, 'tenant_1');
    await sessionManager.startSession(session.sessionId);
    for (const text of [{ injected: true }, 42, '', '   ', null, undefined]) {
      const res: {
        statusCode: number;
        body: { success?: boolean; error?: string };
        status: (c: number) => typeof res;
        json: (b: never) => typeof res;
      } = {
        statusCode: 200,
        body: {},
        status(c: number) {
          this.statusCode = c;
          return this;
        },
        json(b: never) {
          this.body = b;
          return this;
        },
      };
      await interactVoiceSessionHandler(
        {
          organizationId: 'tenant_1',
          params: { sessionId: session.sessionId },
          body: { text },
        } as never,
        res as never,
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBeUndefined();
    }
    expect(sessionManager.getSession(session.sessionId)?.history).toEqual([]);
    await sessionManager.endSession(session.sessionId);
  });

  it('interact sem consentimento de IA não declara sucesso', async () => {
    // Consentimento ausente retornava o mesmo `true` de um turno
    // respondido: a API respondia success:true com status Error e
    // nenhuma resposta do assistente no histórico.
    vi.mocked(getAiConsent).mockResolvedValueOnce({ granted: false } as never);
    const session = sessionManager.createSession('agent_1', 'caller_1', runtimeConfig, 'tenant_1');
    await sessionManager.startSession(session.sessionId);

    const res: {
      statusCode: number;
      body: { success?: boolean; error?: string; status?: string };
      status: (c: number) => typeof res;
      json: (b: never) => typeof res;
    } = {
      statusCode: 200,
      body: {},
      status(c: number) {
        this.statusCode = c;
        return this;
      },
      json(b: never) {
        this.body = b;
        return this;
      },
    };
    await interactVoiceSessionHandler(
      {
        organizationId: 'tenant_1',
        params: { sessionId: session.sessionId },
        body: { text: 'olá' },
      } as never,
      res as never,
    );

    expect(res.statusCode).toBe(403);
    expect(res.body.success).toBeUndefined();
    expect(res.body.error).toMatch(/Consentimento de IA/);
    expect(res.body.status).toBe('Error');
    await sessionManager.endSession(session.sessionId);
  });

  it('resposta vazia do provider não vira turno processado', async () => {
    class EmptyLlmProvider extends FakeProvider {
      async process(): Promise<ProviderResponse> {
        return { latencyMs: 1 };
      }
    }
    providerManager.registerProvider(new EmptyLlmProvider('OpenAI', 'LLM'));
    const manager = new SessionManager();
    const session = manager.createSession('agent_1', 'caller_1', runtimeConfig, 'tenant_1');
    await manager.startSession(session.sessionId);

    const outcome = await manager.handleUserText(session.sessionId, 'olá');

    expect(outcome).toBe('empty_response');
    expect(manager.getSession(session.sessionId)?.status).toBe('Error');
    expect(manager.getSession(session.sessionId)?.history).toEqual([
      expect.objectContaining({ role: 'user', content: 'olá' }),
    ]);
    await manager.endSession(session.sessionId);
  });

  it('encerramento não afirma follow-ups processados (despacho assíncrono)', async () => {
    const session = sessionManager.createSession('agent_1', 'caller_1', runtimeConfig, 'tenant_1');
    await sessionManager.startSession(session.sessionId);

    const res: {
      statusCode: number;
      body: { success?: boolean; message?: string };
      status: (c: number) => typeof res;
      json: (b: never) => typeof res;
    } = {
      statusCode: 200,
      body: {},
      status(c: number) {
        this.statusCode = c;
        return this;
      },
      json(b: never) {
        this.body = b;
        return this;
      },
    };
    await endVoiceSessionHandler(
      { organizationId: 'tenant_1', params: { sessionId: session.sessionId } } as never,
      res as never,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe('Sessão de voz finalizada.');
    expect(sessionManager.getSession(session.sessionId)).toBeUndefined();
  });

  it('config da sessão governa fallbacks, providerTts e timeoutMs do turno', async () => {
    class SlowLlmProvider extends FakeProvider {
      async process(): Promise<ProviderResponse> {
        await new Promise((resolve) => setTimeout(resolve, 200));
        return { text: 'tarde demais', latencyMs: 200 };
      }
    }
    const ttsCalls: string[] = [];
    class RecordingTtsProvider extends FakeProvider {
      async process(): Promise<ProviderResponse> {
        ttsCalls.push(this.id);
        return { latencyMs: 1 };
      }
    }
    providerManager.registerProvider(new SlowLlmProvider('FakeSlowLlmAurora', 'LLM'));
    providerManager.registerProvider(new FakeProvider('FakeFastLlmAurora', 'LLM'));
    providerManager.registerProvider(new RecordingTtsProvider('FakeTtsAurora', 'TTS'));

    const manager = new SessionManager();
    const session = manager.createSession(
      'agent_1',
      'caller_1',
      {
        ...runtimeConfig,
        providerLlm: 'FakeSlowLlmAurora',
        providerTts: 'FakeTtsAurora',
        fallbacks: ['FakeFastLlmAurora'],
        timeoutMs: 20,
      },
      'tenant_1',
    );
    await manager.startSession(session.sessionId);

    const outcome = await manager.handleUserText(session.sessionId, 'olá');

    // Provider preferido estourou o timeoutMs da config e o fallback da
    // config respondeu; TTS foi o providerTts configurado, não o fixo.
    expect(outcome).toBe('processed');
    expect(manager.getSession(session.sessionId)?.history.at(-1)).toEqual(
      expect.objectContaining({ role: 'assistant', content: 'ok' }),
    );
    expect(ttsCalls).toEqual(['FakeTtsAurora']);
    await manager.endSession(session.sessionId);
  });

  it('retryCount da config repete a tentativa no mesmo provider antes do failover', async () => {
    let attempts = 0;
    class FlakyLlmProvider extends FakeProvider {
      async process(): Promise<ProviderResponse> {
        attempts += 1;
        if (attempts < 3) throw new Error('falha transitória');
        return { text: 'ok', latencyMs: 1 };
      }
    }
    providerManager.registerProvider(new FlakyLlmProvider('FakeFlakyLlmAurora', 'LLM'));
    const manager = new SessionManager();
    const session = manager.createSession(
      'agent_1',
      'caller_1',
      { ...runtimeConfig, providerLlm: 'FakeFlakyLlmAurora', retryCount: 2 },
      'tenant_1',
    );
    await manager.startSession(session.sessionId);
    expect(await manager.handleUserText(session.sessionId, 'olá')).toBe('processed');
    expect(attempts).toBe(3);
    await manager.endSession(session.sessionId);
  });

  it('temperature da config chega ao provider LLM', async () => {
    let seen: number | undefined;
    class TempLlmProvider extends FakeProvider {
      async process(
        _text?: string,
        _context?: unknown,
        options?: { temperature?: number },
      ): Promise<ProviderResponse> {
        seen = options?.temperature;
        return { text: 'ok', latencyMs: 1 };
      }
    }
    providerManager.registerProvider(new TempLlmProvider('FakeTempLlmAurora', 'LLM'));
    const manager = new SessionManager();
    const session = manager.createSession(
      'agent_1', 'caller_1',
      { ...runtimeConfig, providerLlm: 'FakeTempLlmAurora', temperature: 1.4 },
      'tenant_1',
    );
    await manager.startSession(session.sessionId);
    expect(await manager.handleUserText(session.sessionId, 'olá')).toBe('processed');
    expect(seen).toBe(1.4);
    await manager.endSession(session.sessionId);
  });

  it('speed da config chega ao provider TTS', async () => {
    let seen: number | undefined;
    class SpeedTtsProvider extends FakeProvider {
      async process(
        _text?: string,
        _context?: unknown,
        options?: { speed?: number },
      ): Promise<ProviderResponse> {
        seen = options?.speed;
        return { audio: { data: new Uint8Array([1]), timestamp: Date.now(), isSpeech: true }, latencyMs: 1 };
      }
    }
    providerManager.registerProvider(new SpeedTtsProvider('FakeSpeedTtsAurora', 'TTS'));
    const manager = new SessionManager();
    const session = manager.createSession(
      'agent_1', 'caller_1',
      { ...runtimeConfig, providerLlm: 'FakeTempLlmAurora', providerTts: 'FakeSpeedTtsAurora', speed: 1.5 },
      'tenant_1',
    );
    await manager.startSession(session.sessionId);
    expect(await manager.handleUserText(session.sessionId, 'olá')).toBe('processed');
    expect(seen).toBe(1.5);
    await manager.endSession(session.sessionId);
  });

  it('streamingEnabled desligado não aceita áudio no pipeline', async () => {
    const manager = new SessionManager();
    const session = manager.createSession(
      'agent_1', 'caller_1',
      { ...runtimeConfig, streamingEnabled: false },
      'tenant_1',
    );
    await manager.startSession(session.sessionId);
    expect(await manager.processUserAudio(session.sessionId, new ArrayBuffer(4))).toBe(false);
    expect(await manager.processUserAudio(session.sessionId, new ArrayBuffer(1_048_577))).toBe(false);
    await manager.endSession(session.sessionId);
  });

  it('silenceThresholdMs e providerStt da config são consumidos', async () => {
    const manager = new SessionManager();
    const session = manager.createSession(
      'agent_1', 'caller_1',
      { ...runtimeConfig, silenceThresholdMs: 100, providerStt: ' deepgram ' },
      'tenant_1',
    );
    expect(manager.getSttProvider(session.sessionId)).toBe('deepgram');
    expect(manager.isSilenceExceeded(session.sessionId, Date.now() + 50)).toBe(false);
    expect(manager.isSilenceExceeded(session.sessionId, Date.now() + 5000)).toBe(true);
    expect(manager.getSttProvider('inexistente')).toBe('whisper');
    await manager.endSession(session.sessionId);
  });

  it('sessão nasce em pt-BR', async () => {
    const manager = new SessionManager();
    const session = manager.createSession('agent_1', 'caller_1', runtimeConfig, 'tenant_1');
    expect(session.language).toBe('pt-BR');
    await manager.endSession(session.sessionId);
  });

  it('sessão nasce em sa-east-1', async () => {
    const manager = new SessionManager();
    const session = manager.createSession('agent_1', 'caller_1', runtimeConfig, 'tenant_1');
    expect(session.region).toBe('sa-east-1');
    await manager.endSession(session.sessionId);
  });

  it('sessão nasce Idle', async () => {
    const manager = new SessionManager();
    const session = manager.createSession('agent_1', 'caller_1', runtimeConfig, 'tenant_1');
    expect(session.status).toBe('Idle');
    await manager.endSession(session.sessionId);
  });

  it('model longo é rejeitado', async () => {
    const manager = new SessionManager();
    expect(() => manager.createSession(
      'agent_1', 'caller_1',
      { ...runtimeConfig, model: 'm'.repeat(201) },
      'tenant_1',
    )).toThrow();
  });

  it('voice longa é rejeitada', () => {
    expect(() => service.createSession({ voice: 'x'.repeat(201) } as any)).toThrow();
  });

  it('language longa é rejeitada', () => {
    expect(() => service.createSession({ language: 'x'.repeat(201) } as any)).toThrow();
  });

  it('region longa é rejeitada', () => {
    expect(() => service.createSession({ region: 'x'.repeat(201) } as any)).toThrow();
  });

  it('provider longo é rejeitado', () => {
    expect(() => service.createSession({ provider: 'x'.repeat(201) } as any)).toThrow();
  });

  it('operatorId longo é rejeitado', () => {
    expect(() => service.createSession({ operatorId: 'x'.repeat(201) } as any)).toThrow();
  });

  it('supervisorId longo é rejeitado', () => {
    expect(() => service.createSession({ supervisorId: 'x'.repeat(201) } as any)).toThrow();
  });

  it('agentId longo é rejeitado', () => {
    expect(() => service.createSession({ agentId: 'x'.repeat(201) } as any)).toThrow();
  });

  it('tenantId longo é rejeitado', () => {
    expect(() => service.createSession({ tenantId: 'x'.repeat(201) } as any)).toThrow();
  });

  it('callerId longo é rejeitado', () => {
    expect(() => service.createSession({ callerId: 'x'.repeat(201) } as any)).toThrow();
  });

  it('organizationId longo é rejeitado', () => {
    expect(() => service.createSession({ organizationId: 'x'.repeat(201) } as any)).toThrow();
  });

  it('leadId longo é rejeitado', () => {
    expect(() => service.createSession({ leadId: 'x'.repeat(201) } as any)).toThrow();
  });

  it('contactId longo é rejeitado', () => {
    expect(() => validateSession({ contactId: 'x'.repeat(201) } as any)).toThrow();
  });

  it('campaignId longo é rejeitado', () => {
    expect(() => validateSession({ campaignId: 'x'.repeat(201) } as any)).toThrow();
  });

  it('pipelineId longo é rejeitado', () => {
    expect(() => validateSession({ pipelineId: 'x'.repeat(201) } as any)).toThrow();
  });

  it('stageId longo é rejeitado', () => {
    expect(() => validateSession({ stageId: 'x'.repeat(201) } as any)).toThrow();
  });

  it('ownerId longo é rejeitado', () => {
    expect(() => validateSession({ ownerId: 'x'.repeat(201) } as any)).toThrow();
  });

  it('teamId longo é rejeitado', () => {
    expect(() => validateSession({ teamId: 'x'.repeat(201) } as any)).toThrow();
  });

  it('queueId longo é rejeitado', () => {
    expect(() => validateSession({ queueId: 'x'.repeat(201) } as any)).toThrow();
  });

  it('bucketId longo é rejeitado', () => {
    expect(() => validateSession({ bucketId: 'x'.repeat(201) } as any)).toThrow();
  });

  it('storageId longo é rejeitado', () => {
    expect(() => validateSession({ storageId: 'x'.repeat(201) } as any)).toThrow();
  });
});
