import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateTextOutput } from '../../../../lib/ai/gateway.js';
import { runWithContext } from '../../../../lib/context.js';
import { prisma } from '../../../../lib/prisma.js';
import { scriptAndPromptTool } from '../scriptAndPromptTool.js';

/**
 * DEBT-0015 — regressão: o fallback inline de `script_and_prompt_factory` fabricava conteúdo
 * comercial e o persistia em `Prompt` com `approved: true`. Conteúdo gerado por fallback nunca
 * pode ser gravado como aprovado. Estes testes travam o comportamento correto: falha do
 * gateway retorna erro honesto e NÃO persiste nada; sucesso persiste apenas conteúdo real de IA.
 */

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    prompt: {
      create: vi.fn().mockResolvedValue({ id: 'prompt-1' }),
    },
    aIPendingAction: {
      create: vi.fn().mockResolvedValue({ id: 'pending-1' }),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    lead: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
  },
  withRlsContext: vi.fn((_orgId: string, fn: any) => fn({})),
}));

vi.mock('../../../../lib/ai/gateway.js', () => ({
  generateTextOutput: vi.fn(),
  // features.ts (sales_pitch/objection/email) importa getAiModel deste módulo; precisa existir
  // no mock mesmo sem ser exercitado nestes testes.
  getAiModel: vi.fn(),
}));

const generateTextOutputMock = vi.mocked(generateTextOutput);
const promptCreateMock = vi.mocked(prisma.prompt.create);
const pendingCreateMock = vi.mocked(prisma.aIPendingAction.create);

describe('scriptAndPromptTool (DEBT-0015)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('não persiste Prompt aprovado quando o gateway de IA falha (sem fallback fabricado)', async () => {
    generateTextOutputMock.mockRejectedValueOnce(new Error('provider indisponível'));

    const raw = await runWithContext({ organizationId: 'org-1', userId: 'user-1' }, () =>
      scriptAndPromptTool.invoke({
        artifactType: 'cold_call_script',
        targetAudienceOrPersona: 'CFO de Logística',
        objective: 'Agendar diagnóstico de 15 minutos',
        saveToPromptLibrary: true,
      }),
    );

    const parsed = JSON.parse(String(raw));
    expect(parsed.error).toBeTruthy();
    expect(parsed.success).toBeUndefined();
    expect(parsed.savedPromptId).toBeUndefined();
    // O ponto central do débito: nenhuma linha de Prompt pode ser criada a partir de
    // conteúdo fabricado por fallback.
    expect(promptCreateMock).not.toHaveBeenCalled();
  });

  // DEM-20261211-011: salvar na biblioteca (Prompt `approved: true`, reutilizado por agentes) é
  // escrita de risco — a ferramenta só cria a AIPendingAction `save_prompt`; o Prompt é gravado pelo
  // executor depois da aprovação humana (coberto em aiPendingAction.service.test.ts).
  it('propõe salvar o Prompt (AIPendingAction) só com conteúdo real do gateway, sem gravar Prompt', async () => {
    generateTextOutputMock.mockResolvedValueOnce({
      text: '# COLD_CALL_SCRIPT — CFO de Logística\n\nRoteiro real gerado pelo modelo.',
    });

    const raw = await runWithContext({ organizationId: 'org-1', userId: 'user-1' }, () =>
      scriptAndPromptTool.invoke({
        artifactType: 'cold_call_script',
        targetAudienceOrPersona: 'CFO de Logística',
        objective: 'Agendar diagnóstico de 15 minutos',
        saveToPromptLibrary: true,
        promptTitle: 'Script CFO Logística',
      }),
    );

    const parsed = JSON.parse(String(raw));
    expect(parsed.success).toBe(true);
    expect(parsed.savedPromptId).toBeNull();
    expect(parsed.promptLibrary).toEqual({
      status: 'pending_human_approval',
      pendingActionId: 'pending-1',
    });
    expect(promptCreateMock).not.toHaveBeenCalled();
    expect(pendingCreateMock).toHaveBeenCalledTimes(1);

    const createArg = pendingCreateMock.mock.calls[0][0] as any;
    expect(createArg.data.organizationId).toBe('org-1');
    expect(createArg.data.action).toBe('save_prompt');
    expect(createArg.data.payload.name).toBe('Script CFO Logística');
    expect(createArg.data.payload.content).toContain('Roteiro real gerado pelo modelo');
    // Garante que o conteúdo proposto é o texto retornado pelo gateway, não um template.
    expect(createArg.data.payload.content).not.toContain('Abertura Quebra-Gelo');
  });

  it('não propõe nada quando saveToPromptLibrary é false', async () => {
    generateTextOutputMock.mockResolvedValueOnce({ text: 'Roteiro real.' });

    const raw = await runWithContext({ organizationId: 'org-1', userId: 'user-1' }, () =>
      scriptAndPromptTool.invoke({
        artifactType: 'cold_call_script',
        targetAudienceOrPersona: 'CFO de Logística',
        objective: 'Agendar diagnóstico',
        saveToPromptLibrary: false,
      }),
    );

    expect(JSON.parse(String(raw)).promptLibrary).toEqual({ status: 'not_requested' });
    expect(pendingCreateMock).not.toHaveBeenCalled();
    expect(promptCreateMock).not.toHaveBeenCalled();
  });

  it('falha ao registrar a proposta: devolve erro (sem sucesso falso) e o conteúdo gerado', async () => {
    generateTextOutputMock.mockResolvedValueOnce({ text: 'Roteiro real.' });
    pendingCreateMock.mockRejectedValueOnce(new Error('db down'));

    const raw = await runWithContext({ organizationId: 'org-1', userId: 'user-1' }, () =>
      scriptAndPromptTool.invoke({
        artifactType: 'cold_call_script',
        targetAudienceOrPersona: 'CFO de Logística',
        objective: 'Agendar diagnóstico',
        saveToPromptLibrary: true,
      }),
    );

    const parsed = JSON.parse(String(raw));
    expect(parsed.success).toBeUndefined();
    expect(parsed.error).toBeTruthy();
    expect(parsed.content).toBe('Roteiro real.');
    expect(promptCreateMock).not.toHaveBeenCalled();
  });
});
