import { describe, expect, it, vi } from 'vitest';
import {
  executeVoiceCommandWithCommit,
  type DatabaseMutationRunner,
  type VoiceCommandPayload,
} from '../../../../src/features/voice-hub/commands/command.processor.js';

describe('Voice Command Execution & Atomic Post-Commit Confirmation (B-07 Tito)', () => {
  const baseCommand: VoiceCommandPayload = {
    commandId: 'cmd-voice-001',
    type: 'create_lead',
    organizationId: 'tenant-voice-hub',
    userId: 'user-voice-sdr',
    parameters: {
      leadName: 'Acme Health Corp',
      contactPhone: '+5511999998888',
    },
  };

  it('returns positive confirmation ONLY after database commit succeeds', async () => {
    const mockDbRunner: DatabaseMutationRunner = {
      mutate: vi.fn().mockResolvedValue({ id: 'lead-persisted-123', status: 'Created' }),
    };

    const result = await executeVoiceCommandWithCommit(baseCommand, mockDbRunner);

    expect(result.success).toBe(true);
    expect(result.confirmed).toBe(true);
    expect(result.committedAt).toBeDefined();
    expect(result.data).toEqual({ id: 'lead-persisted-123', status: 'Created' });
    expect(result.evidence).toEqual({ field: 'id', ref: 'lead-persisted-123' });
    expect(mockDbRunner.mutate).toHaveBeenCalledWith('tenant-voice-hub', baseCommand);
  });

  it('guarantees UI never receives positive confirmation when database mutation fails or is aborted', async () => {
    const mockDbRunner: DatabaseMutationRunner = {
      mutate: vi.fn().mockRejectedValue(new Error('Postgres connection pool exhausted or deadlock')),
    };

    const result = await executeVoiceCommandWithCommit(baseCommand, mockDbRunner);

    expect(result.success).toBe(false);
    expect(result.confirmed).toBe(false);
    expect(result.committedAt).toBeUndefined();
    expect(result.error).toContain('Postgres connection pool exhausted or deadlock');
  });

  it('preserves commandId and organizationId context across both success and failure paths', async () => {
    const mockDbSuccess: DatabaseMutationRunner = {
      // Prova do commit (B-07): status solto não confirma; id do registro sim.
      mutate: vi.fn().mockResolvedValue({ id: 'lead-persisted-456', status: 'ok' }),
    };
    const mockDbFail: DatabaseMutationRunner = {
      mutate: vi.fn().mockRejectedValue(new Error('Validation error')),
    };

    const resSuccess = await executeVoiceCommandWithCommit(baseCommand, mockDbSuccess);
    const resFail = await executeVoiceCommandWithCommit(baseCommand, mockDbFail);

    expect(resSuccess.commandId).toBe('cmd-voice-001');
    expect(resSuccess.organizationId).toBe('tenant-voice-hub');
    expect(resFail.commandId).toBe('cmd-voice-001');
    expect(resFail.organizationId).toBe('tenant-voice-hub');
  });

  it('rejects simulated DatabaseMutationRunner before mutating (B-07)', async () => {
    const simRunner: DatabaseMutationRunner = {
      mutate: vi.fn().mockResolvedValue({ simulated: true }),
      simulation: true,
    };

    const result = await executeVoiceCommandWithCommit(baseCommand, simRunner);

    expect(result.success).toBe(false);
    expect(result.confirmed).toBe(false);
    expect(result.simulated).toBe(true);
    expect(result.committedAt).toBeUndefined();
    expect(result.error).toContain('EXECUTOR_SIMULATION_NOT_ALLOWED');
    expect(simRunner.mutate).not.toHaveBeenCalled();
  });

  it('executor pendurado retorna timeout honesto com desfecho desconhecido', async () => {
    const hanging: DatabaseMutationRunner = {
      mutate: vi.fn().mockImplementation(() => new Promise(() => {})),
    };
    const result = await executeVoiceCommandWithCommit(baseCommand, hanging, { timeoutMs: 10 });
    expect(result.success).toBe(false);
    expect(result.confirmed).toBe(false);
    expect(result.timedOut).toBe(true);
    expect(result.error).toContain('EXECUTION_TIMEOUT_UNKNOWN');
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['false', false],
    ['objeto vazio', {}],
    ['status solto sem prova', { status: 'ok' }],
    ['success false', { success: false, id: 'lead-1' }],
    ['count zero (nenhuma linha afetada)', { count: 0 }],
    ['simulado sem marca no runner', { simulated: true, id: 'lead-fake' }],
    ['erro no resultado', { error: 'falha parcial', id: 'lead-1' }],
  ])('executor que resolve %s NÃO confirma execução (B-07)', async (_label, resolved) => {
    const runner: DatabaseMutationRunner = {
      mutate: vi.fn().mockResolvedValue(resolved),
    };
    const result = await executeVoiceCommandWithCommit(baseCommand, runner);
    expect(result.success).toBe(false);
    expect(result.confirmed).toBe(false);
    expect(result.committedAt).toBeUndefined();
    expect(result.evidence).toBeUndefined();
    expect(result.error).toContain('EXECUTION_EVIDENCE_MISSING');
  });

  it.each([
    ['count positivo', { count: 1 }, { field: 'count', ref: 1 }],
    ['activityId', { activityId: 'act-9' }, { field: 'activityId', ref: 'act-9' }],
    ['prova aninhada em data', { data: { leadId: 'lead-9' } }, { field: 'leadId', ref: 'lead-9' }],
  ])('confirma com evidência verificável: %s', async (_label, resolved, evidence) => {
    const runner: DatabaseMutationRunner = {
      mutate: vi.fn().mockResolvedValue(resolved),
    };
    const result = await executeVoiceCommandWithCommit(baseCommand, runner);
    expect(result.success).toBe(true);
    expect(result.confirmed).toBe(true);
    expect(result.evidence).toEqual(evidence);
    expect(result.committedAt).toBeDefined();
  });
});
