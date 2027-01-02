import { describe, expect, it, vi } from 'vitest';
import { WhatsAppConnectorManager } from '../conectorManager.js';

const base = { organizationId: 'org-1', toPhone: '+55 (16) 99999-0000', messageText: 'Olá!' };

function cloudManager(fetchFn: typeof fetch, logger?: never) {
  return new WhatsAppConnectorManager({
    cloudApi: { accessToken: 'token-secreto-teste', phoneNumberId: '123456', fetchFn },
    ...(logger ? { logger } : {}),
  });
}

describe('WhatsAppConnectorManager (N49/C65 — sem sucesso fabricado)', () => {
  it('opt-out bloqueia antes de qualquer transporte', async () => {
    const fetchFn = vi.fn();
    const r = await cloudManager(fetchFn as never).sendMessage({
      ...base, driver: 'CLOUD_API', isOptedOut: true, within24hWindow: true,
    });
    expect(r).toMatchObject({ sent: false, error: 'DISPARO_BLOQUEADO_OPT_OUT' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('sem configuração, nenhum driver finge sucesso', async () => {
    const m = new WhatsAppConnectorManager();
    for (const driver of ['BAILEYS', 'EVOLUTION', 'CLOUD_API'] as const) {
      const r = await m.sendMessage({ ...base, driver, within24hWindow: true });
      expect(r.sent).toBe(false);
      expect(r.error).toBe('TRANSPORTE_NAO_CONFIGURADO');
      expect(r.messageId).toBeUndefined();
    }
  });

  it('Cloud API: texto dentro da janela de 24h envia de verdade e devolve o id da Meta', async () => {
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ messages: [{ id: 'wamid.123' }] }), { status: 200 }));
    const r = await cloudManager(fetchFn as never).sendMessage({
      ...base, driver: 'CLOUD_API', within24hWindow: true,
    });
    expect(r).toMatchObject({ sent: true, messageId: 'wamid.123', driverUsed: 'CLOUD_API' });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/123456/messages');
    expect(JSON.parse(init.body as string)).toMatchObject({ to: '5516999990000', type: 'text' });
  });

  it('Cloud API: fora da janela sem template falha antes de chamar a Meta', async () => {
    const fetchFn = vi.fn();
    const r = await cloudManager(fetchFn as never).sendMessage({ ...base, driver: 'CLOUD_API' });
    expect(r).toMatchObject({ sent: false, error: 'TEMPLATE_OBRIGATORIO_FORA_JANELA_24H' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('Cloud API: template fora da janela é aceito', async () => {
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ messages: [{ id: 'wamid.tpl' }] }), { status: 200 }));
    const r = await cloudManager(fetchFn as never).sendMessage({
      ...base, driver: 'CLOUD_API', templateId: 'boas_vindas', within24hWindow: false,
    });
    expect(r.sent).toBe(true);
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({
      type: 'template', template: { name: 'boas_vindas', language: { code: 'pt_BR' } },
    });
  });

  it('Cloud API: erro HTTP vira erro explícito sem vazar token', async () => {
    const logs: string[] = [];
    const logger = {
      info: (o: object, m: string) => logs.push(JSON.stringify(o) + m),
      warn: (o: object, m: string) => logs.push(JSON.stringify(o) + m),
    };
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ error: { code: 131047 } }), { status: 400 }));
    const m = new WhatsAppConnectorManager({
      cloudApi: { accessToken: 'token-secreto-teste', phoneNumberId: '123456', fetchFn: fetchFn as never },
      logger,
    });
    const r = await m.sendMessage({ ...base, driver: 'CLOUD_API', within24hWindow: true });
    expect(r).toMatchObject({ sent: false, error: 'CLOUD_API_ERRO_131047' });
    expect(logs.join(' ')).not.toContain('token-secreto-teste');
    expect(logs.join(' ')).not.toContain('999990000');
  });

  it('Cloud API: falha de rede e resposta sem id não viram sucesso', async () => {
    const rede = cloudManager((async () => { throw new Error('down'); }) as never);
    expect((await rede.sendMessage({ ...base, driver: 'CLOUD_API', within24hWindow: true })).error)
      .toBe('FALHA_DE_REDE_CLOUD_API');
    const semId = cloudManager((async () =>
      new Response(JSON.stringify({ messages: [] }), { status: 200 })) as never);
    const r = await semId.sendMessage({ ...base, driver: 'CLOUD_API', within24hWindow: true });
    expect(r).toMatchObject({ sent: false, error: 'CLOUD_API_SEM_CONFIRMACAO' });
  });

  it('telefone inválido e mensagem vazia/longas são recusados', async () => {
    const m = cloudManager(vi.fn() as never);
    expect((await m.sendMessage({ ...base, driver: 'CLOUD_API', toPhone: '123', within24hWindow: true })).error)
      .toBe('TELEFONE_INVALIDO');
    expect((await m.sendMessage({ ...base, driver: 'CLOUD_API', messageText: ' ', within24hWindow: true })).error)
      .toBe('MENSAGEM_VAZIA');
    expect((await m.sendMessage({ ...base, driver: 'CLOUD_API', messageText: 'x'.repeat(4097), within24hWindow: true })).error)
      .toBe('MENSAGEM_MUITO_LONGA');
  });

  it('Baileys/Evolution só enviam via sender injetado, com confirmação', async () => {
    const m = new WhatsAppConnectorManager({
      evolutionSend: async () => ({ messageId: 'evo-1' }),
      baileysSend: async () => { throw new Error('sessão caída'); },
    });
    expect(await m.sendMessage({ ...base, driver: 'EVOLUTION' }))
      .toMatchObject({ sent: true, messageId: 'evo-1' });
    expect(await m.sendMessage({ ...base, driver: 'BAILEYS' }))
      .toMatchObject({ sent: false, error: 'FALHA_NO_TRANSPORTE' });
  });
});
