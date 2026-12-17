import { describe, expect, it } from 'vitest';
import { shouldCompressResponse } from '../../../src/bootstrap/security.js';

function fakeRes(contentType: string, cacheControl?: string) {
  return {
    getHeader: (name: string) =>
      name.toLowerCase() === 'content-type'
        ? contentType
        : name.toLowerCase() === 'cache-control'
          ? cacheControl
          : undefined,
  } as any;
}

describe('shouldCompressResponse', () => {
  it('nunca comprime SSE', () => {
    expect(shouldCompressResponse({} as any, fakeRes('text/event-stream'))).toBe(false);
    expect(
      shouldCompressResponse({} as any, fakeRes('text/event-stream; charset=utf-8')),
    ).toBe(false);
  });

  it('comprime JSON e respeita no-transform', () => {
    expect(shouldCompressResponse({} as any, fakeRes('application/json'))).toBe(true);
    expect(
      shouldCompressResponse({} as any, fakeRes('application/json', 'no-transform')),
    ).toBe(false);
  });
});
