import { describe, expect, it, vi } from 'vitest';
import { RoleplayUseCases } from '@/features/roleplay/application/RoleplayUseCases';
import type {
  RoleplayPersona,
  RoleplayRepository,
  RoleplaySession,
} from '@/features/roleplay/domain/Roleplay';
import { InMemoryRoleplayRepository } from '@/features/roleplay/infra/PrismaRoleplayRepository';
import type { RoleplayAiService } from '@/features/roleplay/services/roleplay-ai.service';

function createMockAiService(overrides?: Partial<RoleplayAiService>): RoleplayAiService {
  return {
    simulateCustomerResponse: vi.fn().mockResolvedValue({
      personaReply: 'Entendi\u200b, mas o payback é viável?',
      currentLeadInterest: 70,
      isDealClosed: false,
      isDealLost: false,
    }),
    evaluateSession: vi.fn().mockResolvedValue({
      overallScore: 82,
      clarityScore: 85,
      objectionHandlingScore: 80,
      closingAttemptScore: 75,
      strengths: ['Clareza\u200b na proposta', '\ufeff'],
      weaknesses: ['Explorar\u200b riscos técnicos'],
      actionableFeedback: '\u200b\ufeff',
    }),
    ...overrides,
  } as unknown as RoleplayAiService;
}

const legacyPersona = {
  id: 'ｃｆｏ-ｌｅｇａｄｏ\u200b',
  name: 'Roberto\u200b Valente',
  title: 'Diretor\ufeff Financeiro',
  companyType: 'Indústria\u200b Metalúrgica',
  difficulty: 'ＡＶＡＮＣＡＤＯ',
  scenario: 'Corte\u200b de despesas',
  coreObjections: ['\u200b', 'ROI\u200b alto'],
  personalityTraits: ['Analítico\u200b', '\ufeff'],
} as unknown as RoleplayPersona;

function stubRepository(session: RoleplaySession): RoleplayRepository {
  return {
    listPersonas: vi.fn().mockResolvedValue([legacyPersona]),
    getPersonaById: vi.fn().mockResolvedValue(legacyPersona),
    createSession: vi.fn(),
    getSession: vi.fn().mockResolvedValue(session),
    addMessage: vi.fn().mockResolvedValue(undefined),
    completeSession: vi.fn().mockResolvedValue(undefined),
    listSessionsByUser: vi.fn().mockResolvedValue([session]),
  } as unknown as RoleplayRepository;
}

describe('RoleplayUseCases — cópia invisível/fullwidth (FIX-PLAYBOOKS-41)', () => {
  it('startSession casa org/usuário/persona em variante e barra persona só-invisível', async () => {
    const useCases = new RoleplayUseCases(
      new InMemoryRoleplayRepository(),
      createMockAiService(),
    );

    const { session, persona, initialGreeting } = await useCases.startSession(
      'ｏｒｇ-１\ufeff',
      'ｕｓｅｒ-１\u200b',
      'ｃｆｏ-ｃéｔｉｃｏ\u200b',
    );

    expect(session.organizationId).toBe('org-1');
    expect(session.userId).toBe('user-1');
    expect(session.personaId).toBe('cfo-cético');
    expect(persona.name).toBe('Roberto Valente');
    expect(initialGreeting).toContain('Roberto Valente');

    await expect(useCases.startSession('org-1', 'user-1', '\u200b\ufeff')).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('sendTurn casa org/sessão em variante, limpa texto livre e barra turno só-invisível', async () => {
    const mockAi = createMockAiService();
    const useCases = new RoleplayUseCases(new InMemoryRoleplayRepository(), mockAi);
    const { session } = await useCases.startSession('org-1', 'user-1', 'cfo-cético');

    const turn = await useCases.sendTurn(
      'ｏｒｇ-１\u200b',
      `${session.id}\ufeff`,
      'Payback\u200b em ４ meses',
    );

    expect(mockAi.simulateCustomerResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        userMessage: 'Payback em ４ meses',
        persona: expect.objectContaining({ difficulty: 'Difícil' }),
      }),
    );
    expect(turn.response).toBe('Entendi, mas o payback é viável?');

    await expect(useCases.sendTurn('org-1', session.id, '\u200b\ufeff')).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(mockAi.simulateCustomerResponse).toHaveBeenCalledTimes(1);
  });

  it('sessão legada COMPLETED em variante não aceita turno novo', async () => {
    const mockAi = createMockAiService();
    const session = {
      id: 'session-1',
      organizationId: 'org-1',
      userId: 'user-1',
      personaId: 'cfo-legado',
      status: 'ＣＯＭＰＬＥＴＥＤ\u200b',
      messages: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as unknown as RoleplaySession;
    const useCases = new RoleplayUseCases(stubRepository(session), mockAi);

    await expect(useCases.sendTurn('org-1', 'session-1', 'oi')).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(mockAi.simulateCustomerResponse).not.toHaveBeenCalled();
  });

  it('persona legada normaliza na listagem/avaliação e feedback da IA sai limpo', async () => {
    const mockAi = createMockAiService();
    const session = {
      id: 'session-1',
      organizationId: 'org-1',
      userId: 'user-1',
      personaId: 'cfo-legado',
      status: 'ＡＣＴＩＶＥ',
      messages: [
        { id: 'm1', role: 'ｕｓｅｒ', content: 'Proposta\u200b comercial', timestamp: 'x' },
      ],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as unknown as RoleplaySession;
    const repo = stubRepository(session);
    const useCases = new RoleplayUseCases(repo, mockAi);

    const personas = await useCases.listPersonas();
    expect(personas[0].id).toBe('cfo-legado');
    expect(personas[0].name).toBe('Roberto Valente');
    expect(personas[0].difficulty).toBe('AVANCADO');
    expect(personas[0].coreObjections).toEqual(['ROI alto']);
    expect(personas[0].personalityTraits).toEqual(['Analítico']);

    const feedback = await useCases.evaluateSession('ｏｒｇ-１', 'ｓｅｓｓｉｏｎ-１\u200b');
    expect(mockAi.evaluateSession).toHaveBeenCalledWith(
      expect.objectContaining({ difficulty: 'Difícil', mainObjection: 'ROI alto' }),
      [{ sender: 'user', text: 'Proposta comercial' }],
      expect.anything(),
    );
    expect(feedback.strengths).toEqual(['Clareza na proposta']);
    expect(feedback.improvementAreas).toEqual(['Explorar riscos técnicos']);
    expect(feedback.summary).toBe('Sem resumo da avaliação.');

    const history = await useCases.getUserHistory('ｏｒｇ-１\ufeff', 'ｕｓｅｒ-１');
    expect(history[0].status).toBe('ACTIVE');
  });
});
