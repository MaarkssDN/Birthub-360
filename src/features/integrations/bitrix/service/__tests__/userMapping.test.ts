import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = {
  user: { findFirst: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('resolveOwnBitrixUserId', () => {
  it('casa por e-mail, case-insensitive', async () => {
    const { resolveOwnBitrixUserId } = await import('../userMapping.js');
    const users = [
      { id: '1', name: 'Ana', email: 'ana@birthhub360.com.br' },
      { id: '2', name: 'Bruno', email: 'bruno@birthhub360.com.br' },
    ];
    expect(resolveOwnBitrixUserId(users, 'ANA@birthhub360.com.br')).toBe('1');
  });

  it('sem correspondência, devolve null — nunca fabrica um vínculo', async () => {
    const { resolveOwnBitrixUserId } = await import('../userMapping.js');
    const users = [{ id: '1', name: 'Ana', email: 'ana@birthhub360.com.br' }];
    expect(resolveOwnBitrixUserId(users, 'carla@birthhub360.com.br')).toBeNull();
  });

  it('usuário do Bitrix sem e-mail (escopo "user" ausente) nunca bate com nada', async () => {
    const { resolveOwnBitrixUserId } = await import('../userMapping.js');
    const users = [{ id: '1', name: 'Ana', email: null }];
    expect(resolveOwnBitrixUserId(users, 'ana@birthhub360.com.br')).toBeNull();
  });

  it('sem e-mail correspondente, cai para o nome completo (sem acento/caixa) quando é único', async () => {
    const { resolveOwnBitrixUserId } = await import('../userMapping.js');
    const users = [
      { id: '308', name: 'Sérgio Ricardo Dantas', email: null },
      { id: '392', name: 'Sérgio Dias', email: 'sergio.pessoal@example.com' },
    ];
    expect(resolveOwnBitrixUserId(users, 'sdr@demo.birthub360.online', 'Sergio  Dias')).toBe('392');
  });

  it('nome ambíguo (dois homônimos) devolve null — nunca escolhe por aproximação', async () => {
    const { resolveOwnBitrixUserId } = await import('../userMapping.js');
    const users = [
      { id: '1', name: 'Sérgio Dias', email: null },
      { id: '2', name: 'Sergio Dias', email: null },
    ];
    expect(resolveOwnBitrixUserId(users, 'sdr@demo.birthub360.online', 'Sérgio Dias')).toBeNull();
  });

  it('e-mail tem precedência sobre o nome', async () => {
    const { resolveOwnBitrixUserId } = await import('../userMapping.js');
    const users = [
      { id: '1', name: 'Sérgio Dias', email: 'outro@birthhub360.com.br' },
      { id: '2', name: 'Maria', email: 'sdr@demo.birthub360.online' },
    ];
    expect(resolveOwnBitrixUserId(users, 'sdr@demo.birthub360.online', 'Sérgio Dias')).toBe('2');
  });
});

describe('resolveBirthubUserNameByEmail', () => {
  it('e-mail nulo devolve null sem consultar o banco', async () => {
    const { resolveBirthubUserNameByEmail } = await import('../userMapping.js');
    const result = await resolveBirthubUserNameByEmail('org-1', null);
    expect(result).toBeNull();
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
  });

  it('usuário Atlas encontrado pelo e-mail devolve o nome', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ name: 'Ana Souza' });
    const { resolveBirthubUserNameByEmail } = await import('../userMapping.js');
    const result = await resolveBirthubUserNameByEmail('org-1', 'ana@birthhub360.com.br');
    expect(result).toBe('Ana Souza');
  });

  it('sem usuário Atlas com esse e-mail, devolve null (não fabrica nome)', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    const { resolveBirthubUserNameByEmail } = await import('../userMapping.js');
    const result = await resolveBirthubUserNameByEmail('org-1', 'desconhecido@bitrix.com');
    expect(result).toBeNull();
  });
});

describe('resolveOwnBitrixUserId — ambiguidade de e-mail', () => {
  it('e-mail duplicado no portal devolve null, nunca o primeiro da lista', async () => {
    const { resolveOwnBitrixUserId } = await import('../userMapping.js');
    const users = [
      { id: '1', name: 'Ana', email: 'comercial@birthhub360.com.br' },
      { id: '2', name: 'Bruno', email: 'Comercial@birthhub360.com.br ' },
    ];
    expect(resolveOwnBitrixUserId(users, 'comercial@birthhub360.com.br', 'Ana')).toBeNull();
  });

  it('normaliza caixa/espaços do e-mail vindo do Bitrix', async () => {
    const { resolveOwnBitrixUserId } = await import('../userMapping.js');
    const users = [{ id: '1', name: 'Ana', email: ' Ana@Birthhub360.com.br ' }];
    expect(resolveOwnBitrixUserId(users, 'ana@birthhub360.com.br')).toBe('1');
  });
});
