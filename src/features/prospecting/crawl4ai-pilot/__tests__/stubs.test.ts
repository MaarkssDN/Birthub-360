import { describe, expect, it } from 'vitest';
// @ts-expect-error stub .mjs do harness, sem tipos
import { assertSafeExternalUrl } from '../stubs/urlGuard.mjs';

describe('piloto Crawl4AI — stub de guard do harness é fail-closed', () => {
  it('aceita só o host sintético em https', async () => {
    await expect(
      assertSafeExternalUrl('https://empresa.exemplo.test/contato'),
    ).resolves.toBeUndefined();
  });

  it('bloqueia rebinding, host qualquer, IP privado e http', async () => {
    await expect(assertSafeExternalUrl('https://rebinding.exemplo.test/')).rejects.toThrow();
    await expect(assertSafeExternalUrl('https://example.com/')).rejects.toThrow();
    await expect(assertSafeExternalUrl('https://169.254.169.254/')).rejects.toThrow();
    await expect(assertSafeExternalUrl('http://empresa.exemplo.test/')).rejects.toThrow();
  });
});
