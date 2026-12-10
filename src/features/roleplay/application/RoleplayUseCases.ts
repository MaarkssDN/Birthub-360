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
    return this.repository.listPersonas();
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
    const persona = await this.repository.getPersonaById(personaId);
    if (!persona) {
      throw new AppError(`Persona não encontrada: ${personaId}`, 404);
    }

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
    const session = await this.repository.getSession(organizationId, sessionId);
    if (!session) throw new AppError('Sessão não encontrada', 404);
    if (session.status === 'COMPLETED') throw new AppError('Sessão já concluída', 409);

    const persona = await this.repository.getPersonaById(session.personaId);
    if (!persona) throw new AppError('Persona não encontrada', 404);

    const userMsg: RoleplayMessage = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content: userText,
      timestamp: new Date().toISOString(),
    };
    await this.repository.addMessage(organizationId, sessionId, userMsg);

    const personaDifficulty =
      persona.difficulty === 'AVANCADO'
        ? ('Difícil' as const)
        : persona.difficulty === 'INTERMEDIARIO'
          ? ('Médio' as const)
          : ('Fácil' as const);

    const personaInput = {
      name: persona.name,
      role: persona.title,
      companyProfile: persona.companyType,
      difficulty: personaDifficulty,
      mainObjection: persona.coreObjections[0] || 'Orçamento restrito',
      personality: persona.personalityTraits.join(', '),
    };

    const history = session.messages.map((m) => ({
      sender: (m.role === 'user' ? 'user' : 'persona') as 'user' | 'persona',
      text: m.content,
    }));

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
        qualificationCriteria = qualRes;
        objections = objRes;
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

    const replyText = aiResponse.personaReply;
    const assistantReply: RoleplayMessage = {
      id: `msg-${Date.now() + 1}`,
      role: 'assistant',
      content: replyText,
      timestamp: new Date().toISOString(),
    };
    await this.repository.addMessage(organizationId, sessionId, assistantReply);

    const turn = session.messages.filter((m) => m.role === 'user').length + 1;
    return { response: replyText, turnCount: turn };
  }

  async evaluateSession(organizationId: string, sessionId: string): Promise<RoleplayFeedback> {
    const session = await this.repository.getSession(organizationId, sessionId);
    if (!session) throw new AppError('Sessão não encontrada', 404);

    const persona = await this.repository.getPersonaById(session.personaId);
    if (!persona) throw new AppError('Persona não encontrada', 404);

    const personaDifficulty =
      persona.difficulty === 'AVANCADO'
        ? ('Difícil' as const)
        : persona.difficulty === 'INTERMEDIARIO'
          ? ('Médio' as const)
          : ('Fácil' as const);

    const personaInput = {
      name: persona.name,
      role: persona.title,
      companyProfile: persona.companyType,
      difficulty: personaDifficulty,
      mainObjection: persona.coreObjections[0] || 'Orçamento restrito',
      personality: persona.personalityTraits.join(', '),
    };

    const history = session.messages.map((m) => ({
      sender: (m.role === 'user' ? 'user' : 'persona') as 'user' | 'persona',
      text: m.content,
    }));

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
        qualificationCriteria = qualRes;
        objections = objRes;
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
      strengths: aiEvaluation.strengths,
      improvementAreas: aiEvaluation.weaknesses,
      summary: aiEvaluation.actionableFeedback,
    };

    await this.repository.completeSession(organizationId, sessionId, feedback);
    return feedback;
  }

  async getUserHistory(organizationId: string, userId: string): Promise<RoleplaySession[]> {
    return this.repository.listSessionsByUser(organizationId, userId);
  }
}
