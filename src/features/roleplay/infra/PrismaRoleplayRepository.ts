import type { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma.js';
import type {
  RoleplayFeedback,
  RoleplayMessage,
  RoleplayPersona,
  RoleplayRepository,
  RoleplaySession,
} from '../domain/Roleplay.js';

export const B2B_PERSONAS: RoleplayPersona[] = [
  {
    id: 'cfo-cético',
    name: 'Roberto Valente',
    title: 'Diretor Financeiro (CFO)',
    companyType: 'Indústria Metalúrgica (Faturamento R$ 120M/ano)',
    difficulty: 'AVANCADO',
    scenario:
      'A empresa está cortando despesas gerais e revisando todos os contratos de software. Roberto só aprova projetos com payback comprovado em menos de 6 meses.',
    coreObjections: [
      'Já temos um CRM legado que está pago e funciona para o básico.',
      'O custo de migração e treinamento da equipe de vendas é muito alto.',
      'Qual é o ROI líquido garantido e qual a garantia caso não atinja as metas?',
    ],
    personalityTraits: ['Analítico', 'Direto', 'Cético com promessas de IA', 'Focado em números'],
  },
  {
    id: 'diretor-operacoes',
    name: 'Mariana Duarte',
    title: 'Diretora de Operações',
    companyType: 'Distribuidora Logística Nacional',
    difficulty: 'INTERMEDIARIO',
    scenario:
      'A equipe comercial é descentralizada e tem baixa adesão a processos formais. Mariana precisa de visibilidade em tempo real sem sobrecarregar a rotina operacional.',
    coreObjections: [
      'Meus vendedores de campo não vão preencher formulários complexos no celular.',
      'Não temos equipe de TI dedicada para fazer integrações complexas.',
      'Quanto tempo leva para colocar o sistema no ar de verdade?',
    ],
    personalityTraits: ['Pragmática', 'Focada em tempo', 'Preocupada com aderência da equipe'],
  },
  {
    id: 'comprador-pressao',
    name: 'Carlos Mendes',
    title: 'Gerente de Compras / Procurement',
    companyType: 'Rede Varejista Regional',
    difficulty: 'INICIANTE',
    scenario:
      'Carlos recebeu a ordem de pesquisar 3 opções de mercado e fechar com a menor taxa de mensalidade possível para o próximo trimestre.',
    coreObjections: [
      'O concorrente X me fez uma proposta 30% mais barata com as mesmas funções.',
      'Preciso de desconto para pagamento à vista ou cancelamento sem multa.',
    ],
    personalityTraits: ['Negociador', 'Focado em preço', 'Busca concessões rápidas'],
  },
];

/** Artefato de cópia (PDF/planilha/página): fullwidth dobra para ASCII via NFKC e
 *  zero-width/BOM/hífen suave saem — a mesma identidade nas duas grafias casa a forma limpa. */
function cleanCopyText(value: unknown): string {
  return typeof value === 'string'
    ? value
        .normalize('NFKC')
        .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
}

/** Texto livre: grafia preservada, só o invisível sai; só-invisível vira vazio (ausente). */
function cleanCopyFreeText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[\u200b-\u200d\ufeff\u00ad]/g, '').trim() : '';
}

function cleanCopyList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const list: string[] = [];
  for (const item of value) {
    const cleaned = cleanCopyFreeText(item);
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      list.push(cleaned);
    }
  }
  return list;
}

function normalizePersona(persona: RoleplayPersona): RoleplayPersona {
  return {
    ...persona,
    id: cleanCopyText(persona.id),
    name: cleanCopyText(persona.name),
    title: cleanCopyText(persona.title),
    companyType: cleanCopyText(persona.companyType),
    difficulty: cleanCopyText(persona.difficulty) as RoleplayPersona['difficulty'],
    scenario: cleanCopyFreeText(persona.scenario),
    coreObjections: cleanCopyList(persona.coreObjections),
    personalityTraits: cleanCopyList(persona.personalityTraits),
  };
}

function findPersona(id: string): RoleplayPersona | null {
  const cleaned = cleanCopyText(id);
  if (!cleaned) return null;
  const persona = B2B_PERSONAS.find((p) => cleanCopyText(p.id) === cleaned);
  return persona ? normalizePersona(persona) : null;
}

function normalizeMessages(value: unknown): RoleplayMessage[] {
  if (!Array.isArray(value)) return [];
  const messages: RoleplayMessage[] = [];
  for (const raw of value as RoleplayMessage[]) {
    const content = cleanCopyFreeText(raw?.content);
    if (!content) continue;
    const role = cleanCopyText(raw?.role).toLowerCase();
    messages.push({
      id: cleanCopyText(raw?.id),
      role: (role === 'user' || role === 'system' ? role : 'assistant') as RoleplayMessage['role'],
      content,
      timestamp: cleanCopyText(raw?.timestamp),
    });
  }
  return messages;
}

interface RoleplaySessionRow {
  id: string;
  organizationId: string;
  userId: string;
  personaId: string;
  overallScore: number;
  clarityScore?: number;
  objectionHandlingScore?: number;
  closingScore?: number;
  strengths?: unknown;
  improvements?: unknown;
  summary?: string | null;
  transcript?: unknown;
  createdAt: Date;
}

function normalizeSessionRow(row: RoleplaySessionRow, withFeedback: boolean): RoleplaySession {
  const summary = cleanCopyFreeText(row.summary);
  const isCompleted = row.overallScore > 0 || Boolean(summary);
  const clarityScore = row.clarityScore ?? 0;
  const objectionHandlingScore = row.objectionHandlingScore ?? 0;
  return {
    id: cleanCopyText(row.id),
    organizationId: cleanCopyText(row.organizationId),
    userId: cleanCopyText(row.userId),
    personaId: cleanCopyText(row.personaId),
    status: isCompleted ? 'COMPLETED' : 'ACTIVE',
    messages: normalizeMessages(row.transcript),
    feedback:
      withFeedback && isCompleted
        ? {
            overallScore: row.overallScore,
            spinSellingScores: {
              situation: clarityScore,
              problem: objectionHandlingScore,
              implication: Math.round((clarityScore + objectionHandlingScore) / 2),
              needPayoff: row.closingScore ?? 0,
            },
            objectionHandlingScore,
            strengths: cleanCopyList(row.strengths),
            improvementAreas: cleanCopyList(row.improvements),
            summary,
          }
        : undefined,
    createdAt: row.createdAt,
    updatedAt: row.createdAt,
  };
}

function normalizeFeedback(feedback: RoleplayFeedback): RoleplayFeedback {
  return {
    ...feedback,
    strengths: cleanCopyList(feedback.strengths),
    improvementAreas: cleanCopyList(feedback.improvementAreas),
    summary: cleanCopyFreeText(feedback.summary) || 'Sem resumo da avaliação.',
  };
}

/**
 * Repositório de produção em PostgreSQL via Prisma (DT-006).
 * Persistência real, multi-tenant e auditável.
 */
export class PrismaRoleplayRepository implements RoleplayRepository {
  async listPersonas(): Promise<RoleplayPersona[]> {
    return B2B_PERSONAS.map(normalizePersona);
  }

  async getPersonaById(id: string): Promise<RoleplayPersona | null> {
    return findPersona(id);
  }

  async createSession(data: {
    organizationId: string;
    userId: string;
    personaId: string;
  }): Promise<RoleplaySession> {
    const organizationId = cleanCopyText(data.organizationId);
    const userId = cleanCopyText(data.userId);
    const personaId = cleanCopyText(data.personaId);
    const persona = await this.getPersonaById(personaId);
    const personaLabel = persona?.name || personaId;
    const difficulty =
      persona?.difficulty === 'AVANCADO'
        ? 'dificil'
        : persona?.difficulty === 'INTERMEDIARIO'
          ? 'medio'
          : 'facil';

    const created = await prisma.roleplaySession.create({
      data: {
        organizationId,
        userId,
        brand: 'geral',
        personaId,
        personaLabel,
        difficulty,
        durationSeconds: 0,
        transcript: [],
        turnEvaluations: [],
        overallScore: 0,
        clarityScore: 0,
        objectionHandlingScore: 0,
        closingScore: 0,
        strengths: [],
        improvements: [],
        summary: '',
      },
    });

    return {
      id: cleanCopyText(created.id),
      organizationId: cleanCopyText(created.organizationId),
      userId: cleanCopyText(created.userId),
      personaId: cleanCopyText(created.personaId),
      status: 'ACTIVE',
      messages: [],
      createdAt: created.createdAt,
      updatedAt: created.createdAt,
    };
  }

  async getSession(organizationId: string, sessionId: string): Promise<RoleplaySession | null> {
    const org = cleanCopyText(organizationId);
    const id = cleanCopyText(sessionId);
    if (!org || !id) return null;
    const row = await prisma.roleplaySession.findFirst({
      where: { id, organizationId: org },
    });
    if (!row) return null;
    return normalizeSessionRow(row, true);
  }

  async addMessage(
    organizationId: string,
    sessionId: string,
    message: RoleplayMessage,
  ): Promise<void> {
    const [normalized] = normalizeMessages([message]);
    if (!normalized) return;
    const session = await this.getSession(organizationId, sessionId);
    if (!session) return;
    const updatedMessages = [...session.messages, normalized];
    await prisma.roleplaySession.update({
      where: { id: session.id },
      data: {
        transcript: updatedMessages as unknown as Prisma.InputJsonValue,
      },
    });
  }

  async completeSession(
    organizationId: string,
    sessionId: string,
    feedback: RoleplayFeedback,
  ): Promise<void> {
    // Só conclui sessão do próprio tenant: id de outra organização não atualiza nada.
    const session = await this.getSession(organizationId, sessionId);
    if (!session) return;
    const cleaned = normalizeFeedback(feedback);
    await prisma.roleplaySession.update({
      where: { id: session.id },
      data: {
        overallScore: cleaned.overallScore,
        clarityScore: cleaned.spinSellingScores.situation,
        objectionHandlingScore: cleaned.objectionHandlingScore,
        closingScore: cleaned.spinSellingScores.needPayoff,
        strengths: cleaned.strengths as unknown as Prisma.InputJsonValue,
        improvements: cleaned.improvementAreas as unknown as Prisma.InputJsonValue,
        summary: cleaned.summary,
      },
    });
  }

  async listSessionsByUser(organizationId: string, userId: string): Promise<RoleplaySession[]> {
    const org = cleanCopyText(organizationId);
    const user = cleanCopyText(userId);
    if (!org || !user) return [];
    const rows = await prisma.roleplaySession.findMany({
      where: { organizationId: org, userId: user },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    const seen = new Set<string>();
    const sessions: RoleplaySession[] = [];
    for (const row of rows) {
      const session = normalizeSessionRow(row, false);
      if (seen.has(session.id)) continue;
      seen.add(session.id);
      sessions.push(session);
    }
    return sessions;
  }
}

/**
 * Repositório em memória mantido para testes isolados sem I/O de banco.
 */
const sessionsStore = new Map<string, RoleplaySession>();

export class InMemoryRoleplayRepository implements RoleplayRepository {
  async listPersonas(): Promise<RoleplayPersona[]> {
    return B2B_PERSONAS.map(normalizePersona);
  }

  async getPersonaById(id: string): Promise<RoleplayPersona | null> {
    return findPersona(id);
  }

  async createSession(data: {
    organizationId: string;
    userId: string;
    personaId: string;
  }): Promise<RoleplaySession> {
    const id = `session-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const session: RoleplaySession = {
      id,
      organizationId: cleanCopyText(data.organizationId),
      userId: cleanCopyText(data.userId),
      personaId: cleanCopyText(data.personaId),
      status: 'ACTIVE',
      messages: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    sessionsStore.set(`${session.organizationId}:${id}`, session);
    return session;
  }

  async getSession(organizationId: string, sessionId: string): Promise<RoleplaySession | null> {
    const org = cleanCopyText(organizationId);
    const id = cleanCopyText(sessionId);
    if (!org || !id) return null;
    return sessionsStore.get(`${org}:${id}`) ?? null;
  }

  async addMessage(
    organizationId: string,
    sessionId: string,
    message: RoleplayMessage,
  ): Promise<void> {
    const key = `${cleanCopyText(organizationId)}:${cleanCopyText(sessionId)}`;
    const session = sessionsStore.get(key);
    const [normalized] = normalizeMessages([message]);
    if (session && normalized) {
      session.messages.push(normalized);
      session.updatedAt = new Date();
    }
  }

  async completeSession(
    organizationId: string,
    sessionId: string,
    feedback: RoleplayFeedback,
  ): Promise<void> {
    const key = `${cleanCopyText(organizationId)}:${cleanCopyText(sessionId)}`;
    const session = sessionsStore.get(key);
    if (session) {
      session.status = 'COMPLETED';
      session.feedback = normalizeFeedback(feedback);
      session.updatedAt = new Date();
    }
  }

  async listSessionsByUser(organizationId: string, userId: string): Promise<RoleplaySession[]> {
    const org = cleanCopyText(organizationId);
    const user = cleanCopyText(userId);
    if (!org || !user) return [];
    const list: RoleplaySession[] = [];
    for (const [key, session] of sessionsStore.entries()) {
      if (key.startsWith(`${org}:`) && cleanCopyText(session.userId) === user) {
        list.push(session);
      }
    }
    return list.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }
}

export const prismaRoleplayRepository = new PrismaRoleplayRepository();
export const inMemoryRoleplayRepository = new InMemoryRoleplayRepository();
