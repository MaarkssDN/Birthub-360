import { describe, expect, it, vi } from 'vitest';
import type { DatabaseMutationRunner } from '../command.processor.js';
import { parseVoiceTranscript } from '../intent.parser.js';
import type { VoiceCommandActor } from '../permission.guard.js';
import { createVoiceCommandRouter } from '../voice-command-router.js';

const agent: VoiceCommandActor = {
  userId: 'u-agent',
  organizationId: 'tenant-voice-hub',
  role: 'agent',
};

describe('Voice Command Intent Parser — comando negado não executa (Tito 64)', () => {
  it.each([
    'não criar lead chamado Maria Silva',
    'nao criar lead chamado Maria Silva',
    'não quero criar lead chamado Maria Silva',
    'nunca registrar atividade descrição: ligou para o cliente',
    'do not create a lead named Maria Silva',
  ])('rejeita comando negado: %s', (transcript) => {
    const result = parseVoiceTranscript(transcript);
    expect(result.status).toBe('unrecognized');
    expect(result.intent).toBeUndefined();
  });

  it('não bloqueia negação fora do escopo do verbo', () => {
    expect(parseVoiceTranscript('criar lead chamado Não Importa').status).toBe('parsed');
    expect(parseVoiceTranscript('não, criar lead chamado Maria Silva').status).toBe('parsed');
    expect(parseVoiceTranscript('criar lead chamado Maria Silva').status).toBe('parsed');
  });

  it('router não chama o executor de create_lead para comando negado', async () => {
    const createLead: DatabaseMutationRunner & { mutate: ReturnType<typeof vi.fn> } = {
      mutate: vi.fn().mockResolvedValue({ id: 'lead-1' }),
    };
    const router = createVoiceCommandRouter({ executors: { create_lead: createLead } });

    const result = await router.processVoiceCommand({
      transcript: 'não criar lead chamado Maria Silva',
      actor: agent,
    });

    expect(result.status).toBe('unrecognized');
    expect(createLead.mutate).not.toHaveBeenCalled();
  });
});
