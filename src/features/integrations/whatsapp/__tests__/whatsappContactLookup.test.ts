import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryRawMock = vi.fn();
vi.mock('../../../../lib/prisma.js', () => ({
  withRlsContext: (fn: (tx: unknown) => unknown) => fn({ $queryRaw: queryRawMock }),
}));

const { findContactByPhone } = await import('../whatsappContactLookup.js');

describe('findContactByPhone — colisão de sufixo fail-closed (R626-5)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('dois contatos com os mesmos últimos dígitos devolve null (ambíguo)', async () => {
    queryRawMock.mockResolvedValue([
      { id: 'c1', email: null },
      { id: 'c2', email: null },
    ]);
    await expect(findContactByPhone('org-1', '+5511999990000')).resolves.toBeNull();
  });

  it('um único contato resolve normalmente', async () => {
    queryRawMock.mockResolvedValue([{ id: 'c1', email: null }]);
    await expect(findContactByPhone('org-1', '+5511999990000')).resolves.toEqual({
      id: 'c1',
      email: null,
    });
  });
});
