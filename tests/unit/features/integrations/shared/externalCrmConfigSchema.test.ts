import { describe, expect, it } from 'vitest';
import { parseCrmConnectionConfig } from '@/features/integrations/shared/externalCrmConfigSchema.js';

// Schema mínimo da config persistida: forma inválida não pode chegar ao
// provider (viraria 401 → 400 "credenciais inválidas" falso). Valores
// sintéticos apenas; nenhum segredo real em fixture.

describe('parseCrmConnectionConfig', () => {
  it('aceita a credencial exigida de cada provider', () => {
    expect(parseCrmConnectionConfig('hubspot', { accessToken: 'tok-sintetico' })).toEqual({
      accessToken: 'tok-sintetico',
    });
    expect(parseCrmConnectionConfig('pipedrive', { apiKey: 'key-sintetica' })).toEqual({
      apiKey: 'key-sintetica',
    });
    expect(parseCrmConnectionConfig('pipedrive', { accessToken: 'tok-sintetico' })).toEqual({
      accessToken: 'tok-sintetico',
    });
    expect(parseCrmConnectionConfig('rdstation', { accessToken: 'tok-sintetico' })).toEqual({
      accessToken: 'tok-sintetico',
    });
    expect(parseCrmConnectionConfig('monday', { apiKey: 'key-sintetica' })).toEqual({
      apiKey: 'key-sintetica',
    });
  });

  it('rejeita credencial ausente, vazia ou só com espaços', () => {
    expect(parseCrmConnectionConfig('hubspot', {})).toBeNull();
    expect(parseCrmConnectionConfig('hubspot', { accessToken: '' })).toBeNull();
    expect(parseCrmConnectionConfig('hubspot', { accessToken: '   ' })).toBeNull();
    // HubSpot só lê accessToken: apiKey sozinha não valida a conexão.
    expect(parseCrmConnectionConfig('hubspot', { apiKey: 'key-sintetica' })).toBeNull();
    expect(parseCrmConnectionConfig('monday', { boardId: '123' })).toBeNull();
  });

  it('rejeita forma que não é objeto', () => {
    expect(parseCrmConnectionConfig('hubspot', null)).toBeNull();
    expect(parseCrmConnectionConfig('hubspot', 'tok-sintetico')).toBeNull();
    expect(parseCrmConnectionConfig('hubspot', 42)).toBeNull();
    expect(parseCrmConnectionConfig('hubspot', [{ accessToken: 'tok-sintetico' }])).toBeNull();
  });

  it('rejeita campo conhecido com tipo errado, mesmo com credencial válida', () => {
    expect(parseCrmConnectionConfig('hubspot', { accessToken: 123 })).toBeNull();
    expect(
      parseCrmConnectionConfig('monday', { apiKey: 'key-sintetica', boardId: 123 }),
    ).toBeNull();
    expect(
      parseCrmConnectionConfig('pipedrive', { apiKey: 'key-sintetica', domain: null }),
    ).toBeNull();
  });

  it('ignora campos desconhecidos e preserva opcionais string', () => {
    expect(
      parseCrmConnectionConfig('monday', {
        apiKey: 'key-sintetica',
        boardId: '123',
        campoFuturo: { qualquer: true },
      }),
    ).toEqual({ apiKey: 'key-sintetica', boardId: '123' });
  });

  it('provider desconhecido não tem schema', () => {
    expect(parseCrmConnectionConfig('provider-removido', { accessToken: 'tok' })).toBeNull();
  });
});
