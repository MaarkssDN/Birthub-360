import type { RoleplayPlaybookPort } from '../../../shared/contracts/roleplayPlaybook.contract.js';
import { container } from '../../../shared/di/container.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type {
  RoleplayFeedback,
  RoleplayMessage,
  RoleplayPersona,
  RoleplayRepository,
  RoleplaySession,
} from '../domain/Roleplay.js';
import { prismaRoleplayRepository } from '../infra/PrismaRoleplayRepository.js';
import { RoleplayAiService } from '../services/roleplay-ai.service.js';

/**
 * Cópia de PDF/planilha/página ou eco de modelo traz artefato de cópia
 * (fullwidth/zero-width): org/usuário/persona/sessão em variante caíam em
 * 404 falso ou criavam sessão em tenant fantasma, status COMPLETED em
 * variante furava a guarda e aceitava turno em sessão concluída, turno
 * só-invisível (truthy) virava mensagem fantasma e chamava a IA, persona
 * legada com dificuldade em variante caía em "Fácil" e objeção só-invisível
 * vencia o padrão (FIX-PLAYBOOKS-41). NFKC dobra fullwidth/NBSP para ASCII
 * e zero-width/BOM/hífen suave são removidos; acento/caixa preservados.
 * Mensagem/resposta/feedback são texto livre: grafia preservada, só o
 * invisível sai. Só-invisível vale como ausente.
 */
const INVISIBLE_COPY_CHARS = /[\u200B-\u200D\uFEFF\u00AD]/g;
function cleanCopyText(value: unknown): string {
  return typeof value === 'string'
    ? value.normalize('NFKC').replace(INVISIBLE_COPY_CHARS, '').trim()
    : '';
}
function cleanCopyFreeText(value: unknown): string {
  return typeof value === 'string' ? value.replace(INVISIBLE_COPY_CHARS, '').trim() : '';
}
function requireCopyText(value: unknown, label: string): string {
  const cleaned = cleanCopyText(value);
  if (!cleaned) throw new AppError(`${label} é obrigatório.`, 400);
  return cleaned;
}
function cleanCopyFreeTextList(values: unknown): string[] {
  return Array.isArray(values)
    ? values.map((value) => cleanCopyFreeText(value)).filter(Boolean)
    : [];
}
function normalizePersona(persona: RoleplayPersona): RoleplayPersona {
  const difficulty = cleanCopyText(persona.difficulty).toUpperCase();
  return {
    ...persona,
    id: cleanCopyText(persona.id),
    name: cleanCopyText(persona.name),
    title: cleanCopyText(persona.title),
    companyType: cleanCopyText(persona.companyType),
    difficulty: (difficulty === 'AVANCADO' || difficulty === 'INTERMEDIARIO'
      ? difficulty
      : 'INICIANTE') as RoleplayPersona['difficulty'],
    scenario: cleanCopyFreeText(persona.scenario),
    coreObjections: cleanCopyFreeTextList(persona.coreObjections),
    personalityTraits: cleanCopyFreeTextList(persona.personalityTraits),
  };
}
function personaInputOf(persona: RoleplayPersona) {
  return {
    name: persona.name,
    role: persona.title,
    companyProfile: persona.companyType,
    difficulty:
      persona.difficulty === 'AVANCADO'
        ? ('Difícil' as const)
        : persona.difficulty === 'INTERMEDIARIO'
          ? ('Médio' as const)
          : ('Fácil' as const),
    mainObjection: persona.coreObjections[0] || 'Orçamento restrito',
    personality: persona.personalityTraits.join(', '),
  };
}
function historyOf(session: RoleplaySession) {
  return session.messages.map((m) => ({
    sender: (cleanCopyText(m.role).toLowerCase() === 'user' ? 'user' : 'persona') as
      | 'user'
      | 'persona',
    text: cleanCopyFreeText(m.content),
  }));
}
function normalizeSession(session: RoleplaySession): RoleplaySession {
  const status = cleanCopyText(session.status).toUpperCase();
  return {
    ...session,
    id: cleanCopyText(session.id),
    organizationId: cleanCopyText(session.organizationId),
    userId: cleanCopyText(session.userId),
    personaId: cleanCopyText(session.personaId),
    status: (status === 'COMPLETED' ? 'COMPLETED' : 'ACTIVE') as RoleplaySession['status'],
  };
}

export class RoleplayUseCases {
  private playbookPort?: RoleplayPlaybookPort;

  constructor(
    private repository: RoleplayRepository = prismaRoleplayRepository,
    private aiService: RoleplayAiService = new RoleplayAiService(),
    playbookPort?: RoleplayPlaybookPort,
  ) {
    this.playbookPort = playbookPort;
  }

  private getPlaybookPort(): RoleplayPlaybookPort | null {
    if (this.playbookPort) return this.playbookPort;
    try {
      return container.resolve<RoleplayPlaybookPort>('RoleplayPlaybookPort');
    } catch {
      return null;
    }
  }

  async listPersonas(): Promise<RoleplayPersona[]> {
    const personas = await this.repository.listPersonas();
    return personas.map(normalizePersona);
  }

  async startSession(
    organizationId: string,
    userId: string,
    personaId: string,
  ): Promise<{
    session: RoleplaySession;
    persona: RoleplayPersona;
    initialGreeting: string;
  }> {
    organizationId = requireCopyText(organizationId, 'organizationId');
    userId = requireCopyText(userId, 'userId');
    personaId = requireCopyText(personaId, 'personaId');
    const found = await this.repository.getPersonaById(personaId);
    if (!found) {
      throw new AppError(`Persona não encontrada: ${personaId}`, 404);
    }
    const persona = normalizePersona(found);

    const session = await this.repository.createSession({ organizationId, userId, personaId });
    const initialGreeting = `Olá. Sou ${persona.name}, ${persona.title}. Estou com minha agenda bastante concorrida hoje, mas tenho 10 minutos. O que você gostaria de me apresentar?`;

    const assistantMsg: RoleplayMessage = {
      id: `msg-${Date.now()}`,
      role: 'assistant',
      content: initialGreeting,
      timestamp: new Date().toISOString(),
    };

    await this.repository.addMessage(organizationId, session.id, assistantMsg);

    return { session, persona, initialGreeting };
  }

  async sendTurn(
    organizationId: string,
    sessionId: string,
    userText: string,
  ): Promise<{ response: string; turnCount: number }> {
    organizationId = requireCopyText(organizationId, 'organizationId');
    sessionId = requireCopyText(sessionId, 'sessionId');
    userText = cleanCopyFreeText(userText);
    if (!userText) throw new AppError('message é obrigatória.', 400);
    const session = await this.repository.getSession(organizationId, sessionId);
    if (!session) throw new AppError('Sessão não encontrada', 404);
    if (cleanCopyText(session.status).toUpperCase() === 'COMPLETED') {
      throw new AppError('Sessão já concluída', 409);
    }

    const found = await this.repository.getPersonaById(cleanCopyText(session.personaId));
    if (!found) throw new AppError('Persona não encontrada', 404);
    const persona = normalizePersona(found);

    const userMsg: RoleplayMessage = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content: userText,
      timestamp: new Date().toISOString(),
    };
    await this.repository.addMessage(organizationId, sessionId, userMsg);

    const personaInput = personaInputOf(persona);
    const history = historyOf(session);

    // Busca matrizes ativas da organização para contextualizar a simulação (DT-007)
    let qualificationCriteria: string[] = [];
    let objections: string[] = [];
    const playbook = this.getPlaybookPort();
    if (playbook) {
      try {
        const [qualRes, objRes] = await Promise.all([
          playbook.findQualificationCriteria(organizationId),
          playbook.findObjections(organizationId),
        ]);
        qualificationCriteria = cleanCopyFreeTextList(qualRes);
        objections = cleanCopyFreeTextList(objRes);
      } catch {
        // Degradação graciosa em caso de falha de leitura secundária
      }
    }

    // Execução real do LLM provider (DT-007: sem MOCK_DATA no caminho produtivo)
    const aiResponse = await this.aiService.simulateCustomerResponse({
      persona: personaInput,
      history,
      userMessage: userText,
      qualificationCriteria,
      objections,
    });

    const replyText = cleanCopyFreeText(aiResponse.personaReply);
    if (!replyText) throw new AppError('Resposta da IA vazia na simulação.', 502);
    const assistantReply: RoleplayMessage = {
      id: `msg-${Date.now() + 1}`,
      role: 'assistant',
      content: replyText,
      timestamp: new Date().toISOString(),
    };
    await this.repository.addMessage(organizationId, sessionId, assistantReply);

    const turn =
      session.messages.filter((m) => cleanCopyText(m.role).toLowerCase() === 'user').length + 1;
    return { response: replyText, turnCount: turn };
  }

  async evaluateSession(organizationId: string, sessionId: string): Promise<RoleplayFeedback> {
    organizationId = requireCopyText(organizationId, 'organizationId');
    sessionId = requireCopyText(sessionId, 'sessionId');
    const session = await this.repository.getSession(organizationId, sessionId);
    if (!session) throw new AppError('Sessão não encontrada', 404);

    const found = await this.repository.getPersonaById(cleanCopyText(session.personaId));
    if (!found) throw new AppError('Persona não encontrada', 404);
    const persona = normalizePersona(found);

    const personaInput = personaInputOf(persona);
    const history = historyOf(session);

    // Busca matrizes ativas da organização para enriquecer o parecer de avaliação pedagógica
    let qualificationCriteria: string[] = [];
    let objections: string[] = [];
    const playbook = this.getPlaybookPort();
    if (playbook) {
      try {
        const [qualRes, objRes] = await Promise.all([
          playbook.findQualificationCriteria(organizationId),
          playbook.findObjections(organizationId),
        ]);
        qualificationCriteria = cleanCopyFreeTextList(qualRes);
        objections = cleanCopyFreeTextList(objRes);
      } catch {
        // Degradação graciosa
      }
    }

    // Avaliação real da IA (DT-007: sem fórmulas matemáticas arbitrárias falsificando avaliação de IA)
    const aiEvaluation = await this.aiService.evaluateSession(personaInput, history, {
      qualificationCriteria,
      objections,
    });

    const feedback: RoleplayFeedback = {
      overallScore: aiEvaluation.overallScore,
      spinSellingScores: {
        situation: aiEvaluation.clarityScore,
        problem: aiEvaluation.objectionHandlingScore,
        implication: Math.round(
          (aiEvaluation.clarityScore + aiEvaluation.objectionHandlingScore) / 2,
        ),
        needPayoff: aiEvaluation.closingAttemptScore,
      },
      objectionHandlingScore: aiEvaluation.objectionHandlingScore,
      strengths: cleanCopyFreeTextList(aiEvaluation.strengths),
      improvementAreas: cleanCopyFreeTextList(aiEvaluation.weaknesses),
      summary: cleanCopyFreeText(aiEvaluation.actionableFeedback) || 'Sem resumo da avaliação.',
    };

    await this.repository.completeSession(organizationId, sessionId, feedback);
    return feedback;
  }

  async getUserHistory(organizationId: string, userId: string): Promise<RoleplaySession[]> {
    organizationId = requireCopyText(organizationId, 'organizationId');
    userId = requireCopyText(userId, 'userId');
    const sessions = await this.repository.listSessionsByUser(organizationId, userId);
    return sessions.map(normalizeSession);
  }
}
