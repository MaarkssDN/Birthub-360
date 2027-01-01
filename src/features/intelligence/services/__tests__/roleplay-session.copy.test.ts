import { beforeEach, describe, expect, it, vi } from 'vitest';

const generateRoleplayEvaluationMock = vi.fn();
vi.mock('@/features/intelligence/services/studio/generators/roleplay', () => ({
  generateRoleplayEvaluation: (...args: unknown[]) => generateRoleplayEvaluationMock(...args),
}));
const createMock = vi.fn();
const findManyMock = vi.fn();
vi.mock('@/lib/prisma', () => ({
  prisma: {
    roleplaySession: {
      create: (...args: unknown[]) => createMock(...args),
      findMany: (...args: unknown[]) => findManyMock(...args),
    },
  },
}));
vi.mock('@/lib/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { finishRoleplaySession, listRoleplaySessions } from '../roleplay-session.service.js';

const evaluation = {
  overallScore: 72,
  clarityScore: 75,
  objectionHandlingScore: 68,
  closingScore: 60,
  strengths: ['Ｏｕｖｉｕ\u200b a dor', 'Ouviu a dor', '\u200b'],
  improvements: ['Ｐｒóｘｉｍｏ passo'],
  summary: '\u200b',
};

describe('FIX-PLAYBOOKS-43 roleplay-session copia', () => {
  beforeEach(() => vi.clearAllMocks());

  it('finish em variante chama IA e persiste limpo', async () => {
    generateRoleplayEvaluationMock.mockResolvedValueOnce(evaluation);
    createMock.mockResolvedValueOnce({ id: 'session_1' });
    const result = await finishRoleplaySession({
      organizationId: 'ｏｒｇ-１\ufeff',
      userId: 'ｕｓｅｒ-１\u200b',
      brand: 'ｇｅｒａｌ' as never,
      brandName: 'Ｂｉｒｔｈ Hub',
      brandDescription: 'Ｒｅｖｅｎｕｅ OS',
      personaId: 'ｇｅｒｅｎｔｅ-ｒｉｓｃｏ',
      personaLabel: 'Ｇｅｒｅｎｔｅ de Risco',
      personaKey: 'ｓｔｒｉｃｔ_ｂｕｙｅｒ' as never,
      difficulty: 'ｄｉｆｉｃｉｌ' as never,
      durationSeconds: 180,
      transcript: [
        { sender: 'ｂｏｔ' as never, text: 'Ａｌô?' },
        { sender: 'ｕｓｅｒ' as never, text: 'ＲＯＩ em 3 meses.' },
        { sender: 'user', text: '\u200b' },
      ],
      turnEvaluations: [
        { clarity: 80, objectionHandling: 60, total: 70, feedback: 'Ｂｏｍ início.' },
        { clarity: 1, objectionHandling: 1, total: 1, feedback: '\u200b' },
      ],
    });
    expect(generateRoleplayEvaluationMock).toHaveBeenCalledWith({
      kind: 'roleplay_evaluation',
      brand: { name: 'Birth Hub', description: 'Revenue OS' },
      inputs: {
        persona: 'strict_buyer',
        difficulty: 'dificil',
        transcript: [
          { sender: 'buyer', text: 'Alô?' },
          { sender: 'sdr', text: 'ROI em 3 meses.' },
        ],
      },
    });
    expect(createMock.mock.calls[0][0].data).toMatchObject({
      organizationId: 'org-1',
      userId: 'user-1',
      brand: 'geral',
      personaId: 'gerente-risco',
      personaLabel: 'Gerente de Risco',
      difficulty: 'dificil',
      strengths: ['Ouviu a dor'],
      improvements: ['Próximo passo'],
      summary: 'Sem resumo da avaliação.',
    });
    expect(createMock.mock.calls[0][0].data.transcript).toHaveLength(2);
    expect(createMock.mock.calls[0][0].data.turnEvaluations).toHaveLength(1);
    expect(result.summary).toBe('Sem resumo da avaliação.');
  });

  it('identidade so-invisivel erro sem IA nem persistir', async () => {
    await expect(
      finishRoleplaySession({
        organizationId: '\u200b',
        userId: 'user-1',
        brand: 'geral',
        brandName: 'Birth',
        brandDescription: 'OS',
        personaId: 'p1',
        personaLabel: 'Persona',
        personaKey: 'strict_buyer',
        difficulty: 'facil',
        durationSeconds: 1,
        transcript: [{ sender: 'user', text: 'oi' }],
        turnEvaluations: [],
      }),
    ).rejects.toThrow();
    expect(generateRoleplayEvaluationMock).not.toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('historico em variante consulta limpo, normaliza legado e deduplica', async () => {
    const createdAt = new Date('2026-09-01T10:00:00Z');
    const row = {
      id: 'ｓｅｓｓｉｏｎ-１',
      personaId: 'ｇｅｒｅｎｔｅ',
      personaLabel: '\u200b',
      difficulty: 'ｄｉｆｉｃｉｌ',
      durationSeconds: 180,
      overallScore: 72,
      clarityScore: 75,
      objectionHandlingScore: 68,
      closingScore: 60,
      strengths: ['Ｏｕｖｉｕ', 'Ouviu', '\u200b'],
      improvements: [],
      summary: '\u200b',
      createdAt,
    };
    findManyMock.mockResolvedValueOnce([row, { ...row, id: 'session-1' }]);
    const result = await listRoleplaySessions('ｏｒｇ-１', 'ｕｓｅｒ-１', 'ｇｅｒａｌ' as never);
    expect(findManyMock).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', userId: 'user-1', brand: 'geral' },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 'session-1',
      personaId: 'gerente',
      personaLabel: 'Persona sem nome',
      difficulty: 'dificil',
      strengths: ['Ouviu'],
      summary: 'Sem resumo da avaliação.',
    });
  });

  it('historico so-invisivel vazio sem consultar', async () => {
    await expect(listRoleplaySessions('\u200b', 'user-1', 'geral')).resolves.toEqual([]);
    expect(findManyMock).not.toHaveBeenCalled();
  });
});
