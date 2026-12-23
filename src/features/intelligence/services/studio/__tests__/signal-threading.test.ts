import { beforeEach, describe, expect, it, vi } from 'vitest';

// H70 DSP-H70-GATEWAY-STUDIO-KINDS-SIGNAL-20261218: a rota POST /studio já cria o signal de
// desconexão e entrega a studioService.generate, mas só o kind assistant repassava as options
// ao gateway — os outros 12 kinds gastavam tokens até o fim com o cliente já desconectado.
// Este teste prova o threading service → generator → shared para kinds structured e texto.

const { invokeTextMock, invokeStructuredMock } = vi.hoisted(() => ({
  invokeTextMock: vi.fn(),
  invokeStructuredMock: vi.fn(),
}));

vi.mock('../shared.js', () => ({
  SYSTEM_RULES: 'REGRAS DO SISTEMA',
  invokeText: (...args: unknown[]) => invokeTextMock(...args),
  invokeStructured: (...args: unknown[]) => invokeStructuredMock(...args),
  streamText: vi.fn(),
  jsonOnlyInstruction: (schema: string) => `RETORNE JSON: ${schema}`,
  stripCodeFence: (value: string) => value.trim(),
  safeIdentifier: (value: string) => value.replace(/[^a-zA-Z0-9_]/g, '_'),
}));

import { StudioService } from '../../studio.service.js';

const brand = { name: 'Birth Hub 360', description: 'Revenue OS de logística' };

describe('studio signal threading (kinds além de assistant)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('kind email (structured) entrega signal/deadline ao invokeStructured', async () => {
    invokeStructuredMock.mockResolvedValueOnce({
      subject: 'Oi',
      body: 'Corpo',
      icpAnalysis: 'Fit',
    });
    const controller = new AbortController();
    const options = { signal: controller.signal, deadlineMs: 5_000 };

    await new StudioService().generate(
      {
        kind: 'email',
        brand,
        inputs: {
          companyName: 'Transportes Silva',
          contactName: 'Maria',
          sector: 'Logística',
          role: 'Diretora de Operações',
          technologies: ['SAP'],
          companySize: '50-200',
          tone: 'consultative',
        },
      },
      options,
    );

    expect(invokeStructuredMock).toHaveBeenCalledTimes(1);
    expect(invokeStructuredMock.mock.calls[0][5]).toEqual(options);
  });

  it('kind automation entrega signal/deadline às DUAS chamadas invokeText paralelas', async () => {
    invokeTextMock.mockResolvedValue('texto gerado');
    const controller = new AbortController();
    const options = { signal: controller.signal, deadlineMs: 7_000 };

    await new StudioService().generate(
      {
        kind: 'automation',
        brand,
        inputs: {
          triggerId: 'new_lead',
          trigger: 'Novo lead criado',
          actionId: 'send_to_bitrix',
          action: 'Enviar para Bitrix',
          toolId: 'bitrix',
          tool: 'Bitrix24',
          aiLayerId: 'qualify',
          aiLayer: 'Qualificação por IA',
          goal: 'Qualificar e enviar leads automaticamente para o Bitrix assim que criados',
        },
      },
      options,
    );

    expect(invokeTextMock).toHaveBeenCalledTimes(2);
    for (const call of invokeTextMock.mock.calls) {
      expect(call[4]).toEqual(options);
    }
  });

  it('kind script (texto) entrega signal/deadline ao invokeText', async () => {
    invokeTextMock.mockResolvedValueOnce('print("ok")');
    const controller = new AbortController();
    const options = { signal: controller.signal, deadlineMs: 3_000 };

    await new StudioService().generate(
      {
        kind: 'script',
        brand,
        inputs: {
          language: 'Python',
          purpose: 'Sincronizar leads',
          framework: 'requests',
          complexity: 'baixa',
          customContext: '',
        },
      },
      options,
    );

    expect(invokeTextMock).toHaveBeenCalledTimes(1);
    expect(invokeTextMock.mock.calls[0][4]).toEqual(options);
  });
});
