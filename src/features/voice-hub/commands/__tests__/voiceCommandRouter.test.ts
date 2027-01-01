import { describe, expect, it, vi } from 'vitest';
import type { DatabaseMutationRunner, VoiceCommandPayload } from '../command.processor.js';
import { VoiceCommandConfirmationManager } from '../confirmation.manager.js';
import { parseVoiceTranscript } from '../intent.parser.js';
import type { VoiceCommandActor } from '../permission.guard.js';
import {
  createVoiceCommandRouter,
  type VoiceCommandExecutorRegistry,
} from '../voice-command-router.js';

const ORG = 'tenant-voice-hub';

const agent: VoiceCommandActor = { userId: 'u-agent', organizationId: ORG, role: 'agent' };
const manager: VoiceCommandActor = { userId: 'u-manager', organizationId: ORG, role: 'manager' };
const admin: VoiceCommandActor = { userId: 'u-admin', organizationId: ORG, role: 'admin' };
const viewer: VoiceCommandActor = { userId: 'u-viewer', organizationId: ORG, role: 'viewer' };

function realRunner(result: unknown = { id: 'persisted-1' }): DatabaseMutationRunner & {
  mutate: ReturnType<typeof vi.fn>;
} {
  return { mutate: vi.fn().mockResolvedValue(result) };
}

function simulationRunner(): DatabaseMutationRunner & {
  mutate: ReturnType<typeof vi.fn>;
} {
  return { mutate: vi.fn().mockResolvedValue({ simulated: true }), simulation: true };
}

function allExecutors(overrides: VoiceCommandExecutorRegistry = {}): VoiceCommandExecutorRegistry {
  return {
    create_lead: realRunner({ id: 'lead-1' }),
    log_activity: realRunner({ id: 'act-1' }),
    schedule_meeting: realRunner({ id: 'mtg-1' }),
    update_deal_stage: realRunner({ id: 'deal-1' }),
    generic_action: realRunner({ id: 'gen-1' }),
    ...overrides,
  };
}

describe('Voice Command Intent Parser (B-07 Tito)', () => {
  it('classifica comando de criação de lead com parâmetros', () => {
    const result = parseVoiceTranscript('criar lead chamado Acme Health');
    expect(result.status).toBe('parsed');
    expect(result.intent?.type).toBe('create_lead');
    expect(result.intent?.parameters.leadName).toBe('Acme Health');
  });

  it('retorna ambiguous quando mais de uma intenção é detectada', () => {
    const result = parseVoiceTranscript('criar lead e agendar reunião amanhã');
    expect(result.status).toBe('ambiguous');
    expect(result.candidates).toContain('create_lead');
    expect(result.candidates).toContain('schedule_meeting');
  });

  it('retorna incomplete quando slot obrigatório está ausente', () => {
    const result = parseVoiceTranscript('agendar reunião');
    expect(result.status).toBe('incomplete');
    expect(result.missingSlots).toContain('dateTime');
  });

  it('retorna unrecognized para fala sem ação executável', () => {
    const result = parseVoiceTranscript('bom dia, tudo bem?');
    expect(result.status).toBe('unrecognized');
  });
});

describe('Voice Command Router — autorização por comando', () => {
  it('nega execução para papel insuficiente sem tocar no executor', async () => {
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors });

    const result = await router.processVoiceCommand({
      transcript: 'criar lead chamado Maria Silva',
      actor: viewer,
    });

    expect(result.status).toBe('denied');
    expect(result.reason).toContain('Permissão negada');
    expect(executors.create_lead!.mutate).not.toHaveBeenCalled();
  });

  it('exige papel manager para update_deal_stage', async () => {
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors });

    const result = await router.processVoiceCommand({
      transcript: 'mover deal DEAL-42 para Ganho',
      actor: agent,
    });

    expect(result.status).toBe('denied');
    expect(executors.update_deal_stage!.mutate).not.toHaveBeenCalled();
  });
});

describe('Voice Command Router — comandos não críticos executam com commit real', () => {
  it('executa create_lead diretamente e só confirma após commit', async () => {
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors });

    const result = await router.processVoiceCommand({
      transcript: 'criar lead chamado Maria Silva',
      actor: agent,
    });

    expect(result.status).toBe('executed');
    expect(result.execution?.confirmed).toBe(true);
    expect(result.execution?.committedAt).toBeDefined();
    expect(executors.create_lead!.mutate).toHaveBeenCalledTimes(1);
  });

  it('retorna falha honesta quando o commit no banco falha', async () => {
    const failing: DatabaseMutationRunner = {
      mutate: vi.fn().mockRejectedValue(new Error('deadlock no Postgres')),
    };
    const router = createVoiceCommandRouter({
      executors: allExecutors({ create_lead: failing }),
    });

    const result = await router.processVoiceCommand({
      transcript: 'criar lead chamado Maria Silva',
      actor: agent,
    });

    expect(result.status).toBe('failed');
    expect(result.execution?.confirmed).toBe(false);
    expect(result.execution?.success).toBe(false);
  });

  it('falha honestamente quando não há executor vinculado (sem falso positivo)', async () => {
    const router = createVoiceCommandRouter({ executors: {} });

    const result = await router.processVoiceCommand({
      transcript: 'criar lead chamado Maria Silva',
      actor: agent,
    });

    expect(result.status).toBe('executor_not_bound');
  });
});

describe('Voice Command Router — execução real vs simulação (B-07)', () => {
  it('executor SIMULADO nunca produz confirmação positiva', async () => {
    const sim = simulationRunner();
    const router = createVoiceCommandRouter({
      executors: allExecutors({ create_lead: sim }),
    });

    const result = await router.processVoiceCommand({
      transcript: 'criar lead chamado Maria Silva',
      actor: agent,
    });

    expect(result.status).toBe('failed');
    expect(result.execution?.confirmed).toBe(false);
    expect(result.execution?.success).toBe(false);
    expect(result.execution?.simulated).toBe(true);
    expect(result.execution?.committedAt).toBeUndefined();
    // Simulação não chega nem a mutar: bloqueio ocorre antes do commit.
    expect(sim.mutate).not.toHaveBeenCalled();
  });
});

describe('Voice Command Router — confirmação ativa para comandos críticos', () => {
  const criticalTranscript = 'mover deal DEAL-42 para Ganho';

  async function startCritical(
    executors: VoiceCommandExecutorRegistry,
    confirmations?: VoiceCommandConfirmationManager,
  ) {
    const router = createVoiceCommandRouter({ executors, confirmations });
    const pending = await router.processVoiceCommand({
      transcript: criticalTranscript,
      actor: manager,
    });
    return { router, pending };
  }

  it('comando crítico NÃO executa sem confirmação — cria pendência', async () => {
    const executors = allExecutors();
    const { pending } = await startCritical(executors);

    expect(pending.status).toBe('needs_confirmation');
    expect(pending.confirmationId).toBeDefined();
    expect(pending.expiresAt).toBeDefined();
    expect(executors.update_deal_stage!.mutate).not.toHaveBeenCalled();
  });

  it('confirmação válida executa o comando pendente original exatamente uma vez', async () => {
    const executors = allExecutors();
    const { router, pending } = await startCritical(executors);

    const confirmed = await router.processVoiceCommand({
      transcript: 'confirmo', // transcript irrelevante na decisão de confirmação
      actor: manager,
      confirmation: { confirmationId: pending.confirmationId!, decision: 'confirm' },
    });

    expect(confirmed.status).toBe('executed');
    expect(confirmed.execution?.confirmed).toBe(true);
    expect(executors.update_deal_stage!.mutate).toHaveBeenCalledTimes(1);

    // Reuso do mesmo token: execução única garantida.
    const replay = await router.processVoiceCommand({
      transcript: 'confirmo',
      actor: manager,
      confirmation: { confirmationId: pending.confirmationId!, decision: 'confirm' },
    });
    expect(replay.status).toBe('confirmation_expired');
    expect(executors.update_deal_stage!.mutate).toHaveBeenCalledTimes(1);
  });

  it('cancelamento explícito não executa nada', async () => {
    const executors = allExecutors();
    const { router, pending } = await startCritical(executors);

    const cancelled = await router.processVoiceCommand({
      transcript: 'cancela',
      actor: manager,
      confirmation: { confirmationId: pending.confirmationId!, decision: 'cancel' },
    });

    expect(cancelled.status).toBe('confirmation_cancelled');
    expect(executors.update_deal_stage!.mutate).not.toHaveBeenCalled();
  });

  it('cancelamento por outro usuário/organização é bloqueado e preserva a pendência', async () => {
    const executors = allExecutors();
    const { router, pending } = await startCritical(executors);
    const denied = await router.processVoiceCommand({
      transcript: 'cancela',
      actor: { userId: 'u-intruso', organizationId: 'outra-org', role: 'manager' },
      confirmation: { confirmationId: pending.confirmationId!, decision: 'cancel' },
    });
    expect(denied.status).toBe('confirmation_denied');
    const confirmed = await router.processVoiceCommand({
      transcript: 'confirmo',
      actor: manager,
      confirmation: { confirmationId: pending.confirmationId!, decision: 'confirm' },
    });
    expect(confirmed.status).toBe('executed');
  });

  it('confirmationId é aleatório e não deriva do commandId', async () => {
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors });
    const a = await router.processVoiceCommand({
      transcript: criticalTranscript,
      actor: manager,
      commandId: 'cmd-fixo',
    });
    const b = await router.processVoiceCommand({
      transcript: criticalTranscript,
      actor: manager,
      commandId: 'cmd-fixo-2',
    });
    expect(a.confirmationId).not.toBe('vconf-cmd-fixo');
    expect(a.confirmationId).not.toBe(b.confirmationId);
  });

  it('retry com mesmo commandId não reexecuta (idempotência)', async () => {
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors });
    const req = {
      transcript: 'criar lead chamado Acme',
      actor: agent,
      commandId: 'cmd-idem-1',
    };
    const [a, b] = await Promise.all([
      router.processVoiceCommand(req),
      router.processVoiceCommand(req),
    ]);
    const c = await router.processVoiceCommand(req);
    expect(a.status).toBe('executed');
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(executors.create_lead!.mutate).toHaveBeenCalledTimes(1);
  });

  it('retry em outra instância devolve resultado concluído do store compartilhado', async () => {
    const shared = new Map<string, unknown>();
    const store = {
      async get(key: string) {
        return shared.get(key) as never;
      },
      async set(key: string, entry: unknown) {
        shared.set(key, entry);
      },
    };
    const executorsA = allExecutors();
    const routerA = createVoiceCommandRouter({ executors: executorsA, idempotencyStore: store });
    const req = { transcript: 'criar lead chamado Acme', actor: agent, commandId: 'cmd-shared-1' };
    const first = await routerA.processVoiceCommand(req);
    expect(first.status).toBe('executed');
    // Aguarda a publicação assíncrona do resultado concluído.
    await new Promise((r) => setTimeout(r, 10));
    const executorsB = allExecutors();
    const routerB = createVoiceCommandRouter({ executors: executorsB, idempotencyStore: store });
    const retry = await routerB.processVoiceCommand(req);
    expect(retry.status).toBe('executed');
    expect(executorsB.create_lead!.mutate).not.toHaveBeenCalled();
  });

  it('claim de outra instância bloqueia execução duplicada concorrente', async () => {
    const store = {
      async get() {
        return undefined;
      },
      async set() {},
      async claim() {
        return false;
      },
      async release() {},
    };
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors, idempotencyStore: store });
    const result = await router.processVoiceCommand({
      transcript: 'criar lead chamado Acme',
      actor: agent,
      commandId: 'cmd-claim-1',
    });
    expect(result.status).toBe('failed');
    expect(result.reason).toContain('em processamento');
    expect(executors.create_lead!.mutate).not.toHaveBeenCalled();
  });

  it('execução mais longa que o TTL renova o claim e bloqueia retry concorrente', async () => {
    // Store compartilhado com expiração real: sem renovação o claim (90ms)
    // expiraria durante a execução (250ms) e a outra instância executaria.
    const claims = new Map<string, { token: string; expiresAt: number }>();
    const shared = new Map<string, unknown>();
    let seq = 0;
    const store = {
      async get(key: string) {
        return shared.get(key) as never;
      },
      async set(key: string, entry: unknown) {
        shared.set(key, entry);
      },
      async claim(key: string, ttlMs: number) {
        const current = claims.get(key);
        if (current && current.expiresAt > Date.now()) return false as const;
        const token = `token-${++seq}`;
        claims.set(key, { token, expiresAt: Date.now() + ttlMs });
        return token;
      },
      async renew(key: string, token: string, ttlMs: number) {
        const current = claims.get(key);
        if (!current || current.token !== token || current.expiresAt <= Date.now()) return false;
        current.expiresAt = Date.now() + ttlMs;
        return true;
      },
      async release(key: string, token?: string) {
        if (claims.get(key)?.token === token) claims.delete(key);
      },
    };
    const slow = {
      mutate: vi.fn(
        () => new Promise((resolve) => setTimeout(() => resolve({ id: 'lead-slow' }), 250)),
      ),
    };
    const routerA = createVoiceCommandRouter({
      executors: allExecutors({ create_lead: slow }),
      idempotencyStore: store,
      claimTtlMs: 90,
      claimRenewIntervalMs: 30,
    });
    const req = { transcript: 'criar lead chamado Acme', actor: agent, commandId: 'cmd-ttl-1' };
    const firstPromise = routerA.processVoiceCommand(req);
    await new Promise((r) => setTimeout(r, 150)); // TTL original já teria expirado
    const executorsB = allExecutors();
    const routerB = createVoiceCommandRouter({
      executors: executorsB,
      idempotencyStore: store,
      claimTtlMs: 90,
      claimRenewIntervalMs: 30,
    });
    const concurrent = await routerB.processVoiceCommand(req);
    expect(concurrent.status).toBe('failed');
    expect(concurrent.reason).toContain('em processamento');
    expect(executorsB.create_lead!.mutate).not.toHaveBeenCalled();
    const first = await firstPromise;
    expect(first.status).toBe('executed');
    expect(first.idempotencyDegraded).toBeUndefined();
    expect(slow.mutate).toHaveBeenCalledTimes(1);
    expect(claims.size).toBe(0); // liberado pelo dono ao concluir
  });

  it('claim perdido na renovação declara degradação, sem sucesso silencioso', async () => {
    const store = {
      async get() {
        return undefined;
      },
      async set() {},
      async claim() {
        return 'token-1';
      },
      async renew() {
        return false; // expirado/readquirido por outra instância
      },
      async release() {},
    };
    const slow = {
      mutate: vi.fn(
        () => new Promise((resolve) => setTimeout(() => resolve({ id: 'lead-1' }), 80)),
      ),
    };
    const router = createVoiceCommandRouter({
      executors: allExecutors({ create_lead: slow }),
      idempotencyStore: store,
      claimTtlMs: 60,
      claimRenewIntervalMs: 20,
    });
    const result = await router.processVoiceCommand({
      transcript: 'criar lead chamado Acme',
      actor: agent,
      commandId: 'cmd-ttl-2',
    });
    expect(result.status).toBe('executed');
    expect(result.idempotencyDegraded).toBe(true);
  });

  it('claim indisponível executa fail-open local DECLARADO, sem sucesso silencioso', async () => {
    const store = {
      async get() {
        return undefined;
      },
      async set() {},
      async claim(): Promise<string> {
        throw new Error('redis down');
      },
      async release() {},
    };
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors, idempotencyStore: store });
    const req = { transcript: 'criar lead chamado Acme', actor: agent, commandId: 'cmd-deg-1' };
    const result = await router.processVoiceCommand(req);
    expect(result.status).toBe('executed');
    expect(result.idempotencyDegraded).toBe(true);
    const retry = await router.processVoiceCommand(req);
    expect(retry.idempotencyDegraded).toBe(true);
    expect(executors.create_lead!.mutate).toHaveBeenCalledTimes(1);
  });

  it('get/set do store indisponíveis declaram degradação no resultado', async () => {
    const store = {
      async get(): Promise<never> {
        throw new Error('redis down');
      },
      async set(): Promise<never> {
        throw new Error('redis down');
      },
      async claim() {
        return 'token-1';
      },
      async renew() {
        return true;
      },
      async release() {},
    };
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors, idempotencyStore: store });
    const result = await router.processVoiceCommand({
      transcript: 'criar lead chamado Acme',
      actor: agent,
      commandId: 'cmd-deg-2',
    });
    expect(result.status).toBe('executed');
    expect(result.idempotencyDegraded).toBe(true);
    expect(executors.create_lead!.mutate).toHaveBeenCalledTimes(1);
  });

  it('store saudável não marca degradação', async () => {
    const shared = new Map<string, unknown>();
    const store = {
      async get(key: string) {
        return shared.get(key) as never;
      },
      async set(key: string, entry: unknown) {
        shared.set(key, entry);
      },
      async claim() {
        return 'token-1';
      },
      async renew() {
        return true;
      },
      async release() {},
    };
    const router = createVoiceCommandRouter({ executors: allExecutors(), idempotencyStore: store });
    const result = await router.processVoiceCommand({
      transcript: 'criar lead chamado Acme',
      actor: agent,
      commandId: 'cmd-deg-3',
    });
    expect(result.status).toBe('executed');
    expect(result.idempotencyDegraded).toBeUndefined();
  });

  it('publicação do desfecho confirmado indisponível declara degradação', async () => {
    const store = {
      async get() {
        return undefined;
      },
      async set(): Promise<never> {
        throw new Error('redis down');
      },
      async claim() {
        return 'token-1';
      },
      async renew() {
        return true;
      },
      async release() {},
      async delete() {},
    };
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors, idempotencyStore: store });
    const pending = await router.processVoiceCommand({
      transcript: criticalTranscript,
      actor: manager,
      commandId: 'cmd-deg-4',
    });
    expect(pending.status).toBe('needs_confirmation');
    expect(pending.idempotencyDegraded).toBe(true);
    const confirmed = await router.processVoiceCommand({
      transcript: 'confirmo',
      actor: manager,
      confirmation: { confirmationId: pending.confirmationId!, decision: 'confirm' },
    });
    expect(confirmed.status).toBe('executed');
    expect(confirmed.idempotencyDegraded).toBe(true);
    expect(executors.update_deal_stage!.mutate).toHaveBeenCalledTimes(1);
  });

  it('retry após confirmação executada devolve executed, não needs_confirmation obsoleto', async () => {
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors });
    const req = { transcript: criticalTranscript, actor: manager, commandId: 'cmd-conf-1' };
    const pending = await router.processVoiceCommand(req);
    expect(pending.status).toBe('needs_confirmation');
    const confirmed = await router.processVoiceCommand({
      transcript: 'confirmo',
      actor: manager,
      confirmation: { confirmationId: pending.confirmationId!, decision: 'confirm' },
    });
    expect(confirmed.status).toBe('executed');
    const retry = await router.processVoiceCommand(req);
    expect(retry.status).toBe('executed');
    expect(executors.update_deal_stage!.mutate).toHaveBeenCalledTimes(1);
  });

  it('retry após confirmação expirada gera nova pendência, não repete a expirada', async () => {
    let currentTime = 1_000_000;
    const confirmations = new VoiceCommandConfirmationManager({
      ttlMs: 1_000,
      now: () => currentTime,
    });
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors, confirmations });
    const req = { transcript: criticalTranscript, actor: manager, commandId: 'cmd-conf-2' };
    const pending = await router.processVoiceCommand(req);
    expect(pending.status).toBe('needs_confirmation');
    currentTime += 2_000; // confirmação expira; idempotência (10min) segue viva
    const retry = await router.processVoiceCommand(req);
    expect(retry.status).toBe('needs_confirmation');
    expect(retry.confirmationId).not.toBe(pending.confirmationId);
    expect(executors.update_deal_stage!.mutate).not.toHaveBeenCalled();
  });

  it('retry após cancelamento gera nova pendência', async () => {
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors });
    const req = { transcript: criticalTranscript, actor: manager, commandId: 'cmd-conf-3' };
    const pending = await router.processVoiceCommand(req);
    const cancelled = await router.processVoiceCommand({
      transcript: 'cancela',
      actor: manager,
      confirmation: { confirmationId: pending.confirmationId!, decision: 'cancel' },
    });
    expect(cancelled.status).toBe('confirmation_cancelled');
    const retry = await router.processVoiceCommand(req);
    expect(retry.status).toBe('needs_confirmation');
    expect(retry.confirmationId).not.toBe(pending.confirmationId);
    expect(executors.update_deal_stage!.mutate).not.toHaveBeenCalled();
  });

  it('commandId reutilizado com comando diferente é bloqueado', async () => {
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors });
    await router.processVoiceCommand({
      transcript: 'criar lead chamado Acme',
      actor: agent,
      commandId: 'cmd-idem-2',
    });
    const conflict = await router.processVoiceCommand({
      transcript: 'criar lead chamado Outra',
      actor: agent,
      commandId: 'cmd-idem-2',
    });
    expect(conflict.status).toBe('failed');
    expect(executors.create_lead!.mutate).toHaveBeenCalledTimes(1);
  });

  it('confirmação expirada é bloqueada honestamente', async () => {
    let currentTime = 1_000_000;
    const confirmations = new VoiceCommandConfirmationManager({
      ttlMs: 1_000,
      now: () => currentTime,
    });
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors, confirmations });

    const pending = await router.processVoiceCommand({
      transcript: criticalTranscript,
      actor: manager,
    });
    expect(pending.status).toBe('needs_confirmation');

    currentTime += 2_000; // TTL expirado

    const expired = await router.processVoiceCommand({
      transcript: 'confirmo',
      actor: manager,
      confirmation: { confirmationId: pending.confirmationId!, decision: 'confirm' },
    });

    expect(expired.status).toBe('confirmation_expired');
    expect(expired.reason).toContain('expirada');
    expect(executors.update_deal_stage!.mutate).not.toHaveBeenCalled();
  });

  it('confirmação de comando inexistente é bloqueada', async () => {
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors });

    const result = await router.processVoiceCommand({
      transcript: 'confirmo',
      actor: manager,
      confirmation: { confirmationId: 'vconf-inexistente', decision: 'confirm' },
    });

    expect(result.status).toBe('confirmation_expired');
    expect(executors.update_deal_stage!.mutate).not.toHaveBeenCalled();
  });

  it('confirmação de OUTRA organização é rejeitada — sem mutação cross-tenant (Silas A2)', async () => {
    const executors = allExecutors();
    const { router, pending } = await startCritical(executors);

    const foreignActor: VoiceCommandActor = {
      userId: 'u-intruso',
      organizationId: 'tenant-outra-org',
      role: 'admin', // papel alto não compensa tenant divergente
    };

    const denied = await router.processVoiceCommand({
      transcript: 'confirmo',
      actor: foreignActor,
      confirmation: { confirmationId: pending.confirmationId!, decision: 'confirm' },
    });

    expect(denied.status).toBe('confirmation_denied');
    expect(denied.reason).toContain('organização');
    expect(executors.update_deal_stage!.mutate).not.toHaveBeenCalled();
  });

  it('confirmação por OUTRO usuário da mesma organização é rejeitada (Silas A2)', async () => {
    const executors = allExecutors();
    const { router, pending } = await startCritical(executors);

    const colleague: VoiceCommandActor = {
      userId: 'u-outro-manager',
      organizationId: ORG,
      role: 'manager',
    };

    const denied = await router.processVoiceCommand({
      transcript: 'confirmo',
      actor: colleague,
      confirmation: { confirmationId: pending.confirmationId!, decision: 'confirm' },
    });

    expect(denied.status).toBe('confirmation_denied');
    expect(denied.reason).toContain('outro usuário');
    expect(executors.update_deal_stage!.mutate).not.toHaveBeenCalled();
  });

  it('autorização é revalidada no momento da confirmação', async () => {
    const executors = allExecutors();
    const { router, pending } = await startCritical(executors);

    // Mesmo confirmationId, mas ator sem papel suficiente (agent < manager).
    const denied = await router.processVoiceCommand({
      transcript: 'confirmo',
      actor: agent,
      confirmation: { confirmationId: pending.confirmationId!, decision: 'confirm' },
    });

    expect(denied.status).toBe('confirmation_denied');
    expect(executors.update_deal_stage!.mutate).not.toHaveBeenCalled();
  });
});

describe('Voice Command Router — respostas honestas sem falso positivo', () => {
  it('ambíguo, incompleto e irreconhecível nunca executam', async () => {
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors });

    const ambiguous = await router.processVoiceCommand({
      transcript: 'criar lead e agendar reunião amanhã',
      actor: admin,
    });
    expect(ambiguous.status).toBe('ambiguous');

    const incomplete = await router.processVoiceCommand({
      transcript: 'agendar reunião',
      actor: agent,
    });
    expect(incomplete.status).toBe('incomplete');
    expect(incomplete.missingSlots).toContain('dateTime');

    const unrecognized = await router.processVoiceCommand({
      transcript: 'como está o tempo hoje?',
      actor: agent,
    });
    expect(unrecognized.status).toBe('unrecognized');

    for (const runner of Object.values(executors)) {
      expect(runner!.mutate).not.toHaveBeenCalled();
    }
  });

  it('resultado executado carrega commandId, type e organizationId do comando real', async () => {
    const executors = allExecutors();
    const router = createVoiceCommandRouter({ executors });

    const result = await router.processVoiceCommand({
      transcript: 'registrar atividade descrição: cliente pediu retorno',
      actor: agent,
      commandId: 'cmd-fixed-001',
    });

    expect(result.status).toBe('executed');
    expect(result.commandId).toBe('cmd-fixed-001');
    expect(result.type).toBe('log_activity');
    expect(result.organizationId).toBe(ORG);

    const payload = executors.log_activity!.mutate.mock.calls[0][1] as VoiceCommandPayload;
    expect(payload.organizationId).toBe(ORG);
    expect(payload.userId).toBe(agent.userId);
  });
});
