import { describe, expect, it } from 'vitest';
import {
  parseCatalog,
  parseEndpoints,
  parseMessages,
  validatePortalEndpointUrl,
} from '../svixPortal.api.js';

describe('portal Svix — normalização das respostas do BFF', () => {
  it('aceita lista de endpoints em { data: [] } e descarta itens sem id/url', () => {
    const endpoints = parseEndpoints({
      data: [
        {
          id: 'ep_1',
          url: 'https://cliente.exemplo.com/hook',
          disabled: false,
          filterTypes: ['deal.won', 42],
          createdAt: '2026-12-13T00:00:00.000Z',
        },
        { id: 'ep_2' },
        'lixo',
      ],
    });
    expect(endpoints).toEqual([
      {
        id: 'ep_1',
        url: 'https://cliente.exemplo.com/hook',
        disabled: false,
        filterTypes: ['deal.won'],
        description: undefined,
        createdAt: '2026-12-13T00:00:00.000Z',
      },
    ]);
  });

  it('aceita mensagens em array puro e catálogo com retenção', () => {
    expect(parseMessages([{ id: 'msg_1', eventType: 'deal.won', timestamp: 'x' }, {}])).toEqual([
      { id: 'msg_1', eventType: 'deal.won', timestamp: 'x' },
    ]);
    expect(
      parseCatalog({
        eventTypes: ['deal.won', null],
        retention: { deliveredDays: 30, failedDays: 90 },
      }),
    ).toEqual({ eventTypes: ['deal.won'], retention: { deliveredDays: 30, failedDays: 90 } });
  });

  it('resposta inesperada vira lista vazia, nunca dado inventado', () => {
    expect(parseEndpoints(null)).toEqual([]);
    expect(parseMessages({ erro: true })).toEqual([]);
    expect(parseCatalog(undefined).eventTypes).toEqual([]);
  });
});

describe('portal Svix — validação de URL espelhando o BFF', () => {
  it('aceita https público', () => {
    expect(validatePortalEndpointUrl('https://cliente.exemplo.com/hook')).toBe(
      'https://cliente.exemplo.com/hook',
    );
  });

  it('recusa http, credencial embutida e host privado/local', () => {
    expect(validatePortalEndpointUrl('http://cliente.exemplo.com/hook')).toBeNull();
    expect(validatePortalEndpointUrl('https://user:pass@cliente.exemplo.com/hook')).toBeNull();
    expect(validatePortalEndpointUrl('https://localhost/hook')).toBeNull();
    expect(validatePortalEndpointUrl('https://192.168.0.10/hook')).toBeNull();
    expect(validatePortalEndpointUrl('não é url')).toBeNull();
  });
});
