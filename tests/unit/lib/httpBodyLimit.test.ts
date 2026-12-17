import { describe, expect, it } from 'vitest';
import {
  readResponseBodyWithLimit,
  ResponseBodyTooLargeError,
} from '../../../src/lib/http.js';

describe('readResponseBodyWithLimit', () => {
  it('lê corpo dentro do limite', async () => {
    const res = new Response('hello');
    await expect(readResponseBodyWithLimit(res, 10)).resolves.toEqual(Buffer.from('hello'));
  });

  it('rejeita pelo Content-Length declarado', async () => {
    const res = new Response('x'.repeat(100));
    await expect(readResponseBodyWithLimit(res, 10)).rejects.toBeInstanceOf(
      ResponseBodyTooLargeError,
    );
  });

  it('aborta streaming que passa do limite sem Content-Length', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(8));
        controller.enqueue(new Uint8Array(8));
        controller.close();
      },
    });
    const res = new Response(stream);
    await expect(readResponseBodyWithLimit(res, 10)).rejects.toBeInstanceOf(
      ResponseBodyTooLargeError,
    );
  });
});
