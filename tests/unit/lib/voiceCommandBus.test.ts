import { afterEach, describe, expect, it, vi } from 'vitest';
import { voiceCommandBus } from '@/lib/voiceCommandBus';

afterEach(() => {
  // Cada teste registra sob um ownerId próprio, mas por segurança (o bus é módulo singleton,
  // estado sobrevive entre testes) garante que nenhum comando de um teste vaze pro próximo.
  voiceCommandBus.unregister('owner-a');
  voiceCommandBus.unregister('owner-b');
});

describe('voiceCommandBus', () => {
  it('dispara o handler do comando cuja keyword aparece no texto', async () => {
    const handler = vi.fn();
    voiceCommandBus.registerCommands('owner-a', [
      {
        keywords: ['iniciar foco'],
        phrase: 'iniciar foco',
        confirmationLabel: 'Iniciou o foco',
        handler,
      },
    ]);

    const result = await voiceCommandBus.tryHandle('quero iniciar foco agora');

    expect(handler).toHaveBeenCalledOnce();
    expect(result).toBe('Iniciou o foco');
  });

  it('devolve null quando nenhum comando registrado bate com o texto', async () => {
    voiceCommandBus.registerCommands('owner-a', [
      { keywords: ['iniciar foco'], phrase: 'x', confirmationLabel: 'x', handler: vi.fn() },
    ]);

    expect(await voiceCommandBus.tryHandle('abrir o crm')).toBeNull();
  });

  it('suporta múltiplos donos registrados ao mesmo tempo, sem um sobrescrever o outro', async () => {
    const handlerA = vi.fn();
    const handlerB = vi.fn();
    voiceCommandBus.registerCommands('owner-a', [
      {
        keywords: ['sincronizar'],
        phrase: 'sincronizar',
        confirmationLabel: 'Sincronizou',
        handler: handlerA,
      },
    ]);
    voiceCommandBus.registerCommands('owner-b', [
      { keywords: ['pausar'], phrase: 'pausar', confirmationLabel: 'Pausou', handler: handlerB },
    ]);

    await voiceCommandBus.tryHandle('pausar o timer');

    expect(handlerA).not.toHaveBeenCalled();
    expect(handlerB).toHaveBeenCalledOnce();
  });

  it('registerCommands com [] remove os comandos daquele dono (equivalente a unregister)', async () => {
    const handler = vi.fn();
    voiceCommandBus.registerCommands('owner-a', [
      { keywords: ['sincronizar'], phrase: 'x', confirmationLabel: 'x', handler },
    ]);
    voiceCommandBus.registerCommands('owner-a', []);

    expect(await voiceCommandBus.tryHandle('sincronizar')).toBeNull();
    expect(handler).not.toHaveBeenCalled();
  });

  it('unregister remove só os comandos do dono indicado', async () => {
    const handlerA = vi.fn();
    const handlerB = vi.fn();
    voiceCommandBus.registerCommands('owner-a', [
      { keywords: ['sincronizar'], phrase: 'x', confirmationLabel: 'x', handler: handlerA },
    ]);
    voiceCommandBus.registerCommands('owner-b', [
      { keywords: ['pausar'], phrase: 'y', confirmationLabel: 'y', handler: handlerB },
    ]);

    voiceCommandBus.unregister('owner-a');

    expect(await voiceCommandBus.tryHandle('sincronizar')).toBeNull();
    expect(await voiceCommandBus.tryHandle('pausar')).toBe('y');
  });

  it('getPhrases agrega as frases de exemplo de todos os donos ativos', async () => {
    voiceCommandBus.registerCommands('owner-a', [
      { keywords: ['x'], phrase: 'Dica A', confirmationLabel: 'Dica A', handler: vi.fn() },
    ]);
    voiceCommandBus.registerCommands('owner-b', [
      { keywords: ['y'], phrase: 'Dica B', confirmationLabel: 'Dica B', handler: vi.fn() },
    ]);

    expect(voiceCommandBus.getPhrases()).toEqual(expect.arrayContaining(['Dica A', 'Dica B']));
  });

  it('handler assíncrono que retorna false não confirma sucesso', async () => {
    voiceCommandBus.registerCommands('owner-a', [
      { keywords: ['sincronizar'], phrase: 'x', confirmationLabel: 'Sincronizou', handler: async () => false },
    ]);
    expect(await voiceCommandBus.tryHandle('sincronizar')).toBeNull();
  });
});
