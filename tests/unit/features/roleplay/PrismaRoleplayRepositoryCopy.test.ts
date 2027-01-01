import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  roleplaySession: {
    create: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

import {
  InMemoryRoleplayRepository,
  PrismaRoleplayRepository,
} from '@/features/roleplay/infra/PrismaRoleplayRepository';

const feedback = {
  overallScore: 80,
  spinSellingScores: { situation: 70, problem: 75, implication: 72, needPayoff: 78 },
  objectionHandlingScore: 75,
  strengths: ['Clareza\u200b na proposta', '\ufeff'],
  improvementAreas: ['Explorar\u200b riscos'],
  summary: 'Boa\u200b condução',
};

describe('PrismaRoleplayRepository — cópia invisível/fullwidth (FIX-PLAYBOOKS-42)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('persona em variante casa a canônica e sessão nasce limpa com dificuldade certa', async () => {
    const repo = new PrismaRoleplayRepository();
    const persona = await repo.getPersonaById('ｄｉｒｅｔｏｒ-ｏｐｅｒａｃｏｅｓ\u200b');
    expect(persona?.id).toBe('diretor-operacoes');
    expect(await repo.getPersonaById('\u200b\ufeff')).toBeNull();

    prismaMock.roleplaySession.create.mockResolvedValue({
      id: 'sess-1',
      organizationId: 'org-1',
      userId: 'user-1',
      personaId: 'diretor-operacoes',
      createdAt: new Date('2026-12-20T12:00:00Z'),
    });
    const session = await repo.createSession({
      organizationId: 'ｏｒｇ-１\ufeff',
      userId: 'ｕｓｅｒ-１\u200b',
      personaId: 'ｄｉｒｅｔｏｒ-ｏｐｅｒａｃｏｅｓ\u200b',
    });
    expect(prismaMock.roleplaySession.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-1',
        userId: 'user-1',
        personaId: 'diretor-operacoes',
        personaLabel: 'Mariana Duarte',
        difficulty: 'medio',
      }),
    });
    expect(session.organizationId).toBe('org-1');
    expect(session.personaId).toBe('diretor-operacoes');
  });

  it('getSession em variante consulta limpo, normaliza legado e summary só-invisível não conclui', async () => {
    const repo = new PrismaRoleplayRepository();
    prismaMock.roleplaySession.findFirst.mockResolvedValue({
      id: 'sess-1',
      organizationId: 'org-1',
      userId: 'user-1',
      personaId: 'ｄｉｒｅｔｏｒ-ｏｐｅｒａｃｏｅｓ\u200b',
      overallScore: 0,
      clarityScore: 0,
      objectionHandlingScore: 0,
      closingScore: 0,
      strengths: [],
      improvements: [],
      summary: '\u200b\ufeff',
      transcript: [
        { id: 'ｍ-１\u200b', role: 'ｕｓｅｒ', content: 'Olá\u200b, tudo bem?', timestamp: '２０２６-１２-２０' },
        { id: 'm-2', role: 'assistant', content: '\u200b', timestamp: '2026-12-20' },
      ],
      createdAt: new Date('2026-12-20T12:00:00Z'),
    });
    const session = await repo.getSession('ｏｒｇ-１\ufeff', 'ｓｅｓｓ-１\u200b');
    expect(prismaMock.roleplaySession.findFirst).toHaveBeenCalledWith({
      where: { id: 'sess-1', organizationId: 'org-1' },
    });
    expect(session?.status).toBe('ACTIVE');
    expect(session?.personaId).toBe('diretor-operacoes');
    expect(session?.messages).toEqual([
      { id: 'm-1', role: 'user', content: 'Olá, tudo bem?', timestamp: '2026-12-20' },
    ]);

    expect(await repo.getSession('\u200b', 'sess-1')).toBeNull();
    expect(prismaMock.roleplaySession.findFirst).toHaveBeenCalledTimes(1);
  });

  it('completeSession não atualiza sessão de outro tenant e grava feedback limpo', async () => {
    const repo = new PrismaRoleplayRepository();
    prismaMock.roleplaySession.findFirst.mockResolvedValue(null);
    await repo.completeSession('ｏｒｇ-２', 'sess-1', feedback);
    expect(prismaMock.roleplaySession.update).not.toHaveBeenCalled();

    prismaMock.roleplaySession.findFirst.mockResolvedValue({
      id: 'sess-1',
      organizationId: 'org-1',
      userId: 'user-1',
      personaId: 'diretor-operacoes',
      overallScore: 0,
      clarityScore: 0,
      objectionHandlingScore: 0,
      closingScore: 0,
      strengths: [],
      improvements: [],
      summary: '',
      transcript: [],
      createdAt: new Date('2026-12-20T12:00:00Z'),
    });
    prismaMock.roleplaySession.update.mockResolvedValue({});
    await repo.completeSession('ｏｒｇ-１\ufeff', 'ｓｅｓｓ-１\u200b', feedback);
    expect(prismaMock.roleplaySession.update).toHaveBeenCalledWith({
      where: { id: 'sess-1' },
      data: expect.objectContaining({
        strengths: ['Clareza na proposta'],
        improvements: ['Explorar riscos'],
        summary: 'Boa condução',
      }),
    });
  });

  it('listSessionsByUser em variante consulta limpo e deduplica legado nas duas grafias', async () => {
    const repo = new PrismaRoleplayRepository();
    const row = {
      id: 'sess-1',
      organizationId: 'org-1',
      userId: 'user-1',
      personaId: 'diretor-operacoes',
      overallScore: 80,
      summary: 'Boa\u200b condução',
      transcript: [],
      createdAt: new Date('2026-12-20T12:00:00Z'),
    };
    prismaMock.roleplaySession.findMany.mockResolvedValue([
      row,
      { ...row, id: 'ｓｅｓｓ-１\u200b' },
    ]);
    const sessions = await repo.listSessionsByUser('ｏｒｇ-１\ufeff', 'ｕｓｅｒ-１\u200b');
    expect(prismaMock.roleplaySession.findMany).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', userId: 'user-1' },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    expect(sessions).toHaveLength(1);
    expect(sessions[0].status).toBe('COMPLETED');

    expect(await repo.listSessionsByUser('\u200b', 'user-1')).toEqual([]);
    expect(prismaMock.roleplaySession.findMany).toHaveBeenCalledTimes(1);
  });

  it('InMemory casa org/persona em variante sem duplicar sessão', async () => {
    const repo = new InMemoryRoleplayRepository();
    const session = await repo.createSession({
      organizationId: 'ｏｒｇ-９\ufeff',
      userId: 'ｕｓｅｒ-９',
      personaId: 'ｃｏｍｐｒａｄｏｒ-ｐｒｅｓｓａｏ\u200b',
    });
    expect(session.organizationId).toBe('org-9');
    expect(session.personaId).toBe('comprador-pressao');
    const found = await repo.getSession('org-9', session.id);
    expect(found?.id).toBe(session.id);
    const list = await repo.listSessionsByUser('ｏｒｇ-９', 'user-9');
    expect(list).toHaveLength(1);
  });
});
