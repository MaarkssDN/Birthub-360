import { describe, expect, it, vi } from 'vitest';
import type { CrmAdapter, CrmConnectionTestResult } from '../adapter.js';
import type { CrmAuthConfig } from '../types.js';
import {
  checkCredentialFormat,
  classifyCredentialFailure,
  classifyPingResponse,
  maskedCredentialHint,
  redactCredential,
  validateCredentialBeforeSave,
} from './credential-validation.js';

// Valores 100% sintéticos — nenhum segredo real (§24).
const BITRIX_WEBHOOK: CrmAuthConfig = {
  type: 'webhook-url',
  url: 'https://minhaempresa.bitrix24.com.br/rest/1/chavesintetica123/',
};
const HUBSPOT_TOKEN: CrmAuthConfig = { type: 'oauth2', accessToken: 'pat-sintetico-0001' };

function fakeAdapter(result: CrmConnectionTestResult | Error): CrmAdapter {
  return {
    provider: 'bitrix',
    supportedKinds: ['deal'],
    testConnection: vi.fn(async () => {
      if (result instanceof Error) throw result;
      return result;
    }),
    listRecords: vi.fn(),
    getRecord: vi.fn(),
    upsertRecord: vi.fn(),
    updateStage: vi.fn(),
    listPipelineStages: vi.fn(),
    parseWebhookEvent: vi.fn(),
    getFieldMappings: vi.fn(),
  } as unknown as CrmAdapter;
}

describe('checkCredentialFormat', () => {
  it('aceita webhook do Bitrix24 e normaliza a barra final', () => {
    const check = checkCredentialFormat('bitrix', {
      type: 'webhook-url',
      url: '  https://minhaempresa.bitrix24.com.br/rest/1/chavesintetica123  ',
    });
    expect(check.ok).toBe(true);
    if (check.ok) {
      expect(check.trimmedSpaces).toBe(true);
      expect(check.auth).toEqual(BITRIX_WEBHOOK);
    }
  });

  it('aceita Bitrix salvo como apiKey com URL (formato atual do painel) e converte', () => {
    const check = checkCredentialFormat('bitrix', {
      type: 'api-key',
      apiKey: 'https://minhaempresa.bitrix24.com.br/rest/1/chavesintetica123/',
    });
    expect(check.ok && check.auth.type).toBe('webhook-url');
  });

  it('recusa senha curta, espaço no meio e URL sem /rest/', () => {
    expect(checkCredentialFormat('hubspot', { type: 'api-key', apiKey: 'senha123' }).ok).toBe(false);
    expect(
      checkCredentialFormat('hubspot', { type: 'api-key', apiKey: 'pat com espaco aqui' }).ok,
    ).toBe(false);
    const semRest = checkCredentialFormat('bitrix', {
      type: 'webhook-url',
      url: 'https://minhaempresa.bitrix24.com.br/chavesintetica123/',
    });
    expect(semRest.ok).toBe(false);
    if (!semRest.ok) expect(semRest.error.code).toBe('formato-invalido');
  });

  it('recusa http, credencial embutida e host privado/metadata (anti-SSRF)', () => {
    for (const url of [
      'http://minhaempresa.bitrix24.com.br/rest/1/chavesintetica123/',
      'https://user:pass@minhaempresa.bitrix24.com.br/rest/1/chavesintetica123/',
      'https://169.254.169.254/rest/1/chavesintetica123/',
      'https://192.168.0.10/rest/1/chavesintetica123/',
      'https://localhost/rest/1/chavesintetica123/',
    ]) {
      expect(checkCredentialFormat('bitrix', { type: 'webhook-url', url }).ok).toBe(false);
    }
  });

  it('vazio vira credencial-ausente; token HubSpot sem prefixo pat- também é aceito', () => {
    const vazio = checkCredentialFormat('hubspot', { type: 'api-key', apiKey: '   ' });
    expect(vazio.ok).toBe(false);
    if (!vazio.ok) expect(vazio.error.code).toBe('credencial-ausente');
    expect(checkCredentialFormat('hubspot', HUBSPOT_TOKEN).ok).toBe(true);
    expect(
      checkCredentialFormat('hubspot', { type: 'oauth2', accessToken: 'token-de-autorizacao-longo' }).ok,
    ).toBe(true);
  });
});

describe('classifyCredentialFailure', () => {
  it('mapeia status HTTP para código tipado em pt-BR', () => {
    expect(classifyCredentialFailure('hubspot', { status: 401 }).code).toBe('credencial-recusada');
    expect(classifyCredentialFailure('hubspot', { status: 403 }).code).toBe('sem-permissao');
    expect(classifyCredentialFailure('bitrix', { status: 404 }).code).toBe('conta-nao-encontrada');
    const limite = classifyCredentialFailure('hubspot', { status: 429 });
    expect(limite.code).toBe('limite-de-consultas');
    expect(limite.retryable).toBe(true);
    expect(classifyCredentialFailure('hubspot', { status: 503 }).code).toBe('crm-indisponivel');
  });

  it('entende a mensagem atual dos adapters ("respondeu HTTP 401")', () => {
    const erro = classifyCredentialFailure('bitrix', { message: 'Bitrix24 respondeu HTTP 401.' });
    expect(erro.code).toBe('credencial-recusada');
    expect(erro.title).toContain('Bitrix24');
    expect(erro.nextStep.length).toBeGreaterThan(0);
  });

  it('classifica texto do provedor e rede; desconhecido não culpa o cliente', () => {
    expect(
      classifyCredentialFailure('bitrix', { message: 'Webhook rejeitado (token inválido/revogado).' }).code,
    ).toBe('credencial-recusada');
    expect(classifyCredentialFailure('hubspot', { message: 'fetch failed' }).code).toBe(
      'crm-indisponivel',
    );
    const generico = classifyCredentialFailure('hubspot', { message: 'algo estranho' });
    expect(generico.code).toBe('desconhecido');
    expect(generico.whatHappened).toContain('Nada foi salvo');
  });
});

describe('validateCredentialBeforeSave', () => {
  it('sucesso: devolve portal para conferência e só a máscara da chave', async () => {
    const adapter = fakeAdapter({ ok: true, portalLabel: 'minhaempresa.bitrix24.com.br' });
    const result = await validateCredentialBeforeSave('bitrix', adapter, BITRIX_WEBHOOK);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.portalLabel).toBe('minhaempresa.bitrix24.com.br');
      expect(result.maskedHint).toBe('••••a123');
      expect(JSON.stringify(result)).not.toContain('chavesintetica');
    }
  });

  it('formato inválido nem chama o CRM', async () => {
    const adapter = fakeAdapter({ ok: true });
    const result = await validateCredentialBeforeSave('bitrix', adapter, {
      type: 'webhook-url',
      url: 'nao-e-url',
    });
    expect(result.ok).toBe(false);
    expect(adapter.testConnection).not.toHaveBeenCalled();
  });

  it('chave recusada e sem permissão viram erros distintos, sem ecoar segredo', async () => {
    const recusada = await validateCredentialBeforeSave(
      'hubspot',
      fakeAdapter({ ok: false, message: 'HubSpot respondeu HTTP 401 ao validar o token.' }),
      HUBSPOT_TOKEN,
    );
    expect(recusada.ok).toBe(false);
    if (!recusada.ok) expect(recusada.error.code).toBe('credencial-recusada');
    expect(JSON.stringify(recusada)).not.toContain('pat-sintetico');

    const semPermissao = await validateCredentialBeforeSave(
      'hubspot',
      fakeAdapter({ ok: false, message: 'HubSpot respondeu HTTP 403 ao validar o token.' }),
      HUBSPOT_TOKEN,
    );
    if (!semPermissao.ok) expect(semPermissao.error.code).toBe('sem-permissao');
  });

  it('exceção de rede e timeout viram crm-indisponivel retryable, sem lançar', async () => {
    const rede = await validateCredentialBeforeSave(
      'hubspot',
      fakeAdapter(new Error('fetch failed')),
      HUBSPOT_TOKEN,
    );
    if (!rede.ok) {
      expect(rede.error.code).toBe('crm-indisponivel');
      expect(rede.error.retryable).toBe(true);
    }
    const lento = fakeAdapter({ ok: true });
    (lento.testConnection as ReturnType<typeof vi.fn>).mockImplementation(
      () => new Promise(() => {}),
    );
    const timeout = await validateCredentialBeforeSave('hubspot', lento, HUBSPOT_TOKEN, {
      timeoutMs: 10,
    });
    if (!timeout.ok) expect(timeout.error.code).toBe('crm-indisponivel');
  });

  it('sem adapter: provedor-nao-suportado com caminho alternativo', async () => {
    const result = await validateCredentialBeforeSave('salesforce', null, HUBSPOT_TOKEN);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('provedor-nao-suportado');
      expect(result.error.nextStep).toContain('planilha');
    }
  });
});

describe('classifyPingResponse (endpoint existente, consumo do wizard N06)', () => {
  it('sucesso do ping vira ok com portal para conferência', () => {
    const result = classifyPingResponse('bitrix', 200, {
      success: true,
      valid: true,
      portalDomain: 'minhaempresa.bitrix24.com.br',
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.message).toContain('minhaempresa.bitrix24.com.br');
  });

  it('400 genérico atual é classificado pelo texto, sem repassar a mensagem crua', () => {
    const result = classifyPingResponse('hubspot', 400, {
      success: false,
      valid: false,
      error: 'Falha ao autenticar no HubSpot. Verifique o token e as permissões.',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(['credencial-recusada', 'sem-permissao']).toContain(result.error.code);
      expect(result.error.title).not.toContain('Falha ao autenticar');
    }
  });

  it('respeita code tipado quando a rota passar a devolvê-lo; 502 vira indisponível', () => {
    const tipado = classifyPingResponse('hubspot', 400, {
      success: false,
      valid: false,
      code: 'limite-de-consultas',
      error: 'texto qualquer',
    });
    if (!tipado.ok) expect(tipado.error.code).toBe('limite-de-consultas');
    const fora = classifyPingResponse('hubspot', 502, { success: false, valid: false });
    if (!fora.ok) expect(fora.error.code).toBe('crm-indisponivel');
  });
});

describe('máscara e redação', () => {
  it('maskedCredentialHint nunca expõe mais que 4 últimos', () => {
    expect(maskedCredentialHint(HUBSPOT_TOKEN)).toBe('••••0001');
    expect(maskedCredentialHint(BITRIX_WEBHOOK)).toBe('••••a123');
  });

  it('redactCredential remove segredo e segmento secreto da URL', () => {
    const texto =
      'falha em https://minhaempresa.bitrix24.com.br/rest/1/chavesintetica123/profile.json token chavesintetica123';
    const limpo = redactCredential(texto, BITRIX_WEBHOOK);
    expect(limpo).not.toContain('chavesintetica123');
    expect(limpo).toContain('••••');
  });
});
