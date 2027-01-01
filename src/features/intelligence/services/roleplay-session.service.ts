import type { Prisma } from '@prisma/client';
import type { PlaybookKey } from '../../../config/playbooks.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { generateRoleplayEvaluation } from './studio/generators/roleplay.js';

export interface RoleplayFinishTranscriptMessage {
  sender: 'bot' | 'user';
  text: string;
}

export interface RoleplayFinishTurnEvaluation {
  clarity: number;
  objectionHandling: number;
  total: number;
  feedback: string;
}

export interface RoleplayFinishInput {
  organizationId: string;
  userId: string;
  brand: PlaybookKey;
  brandName: string;
  brandDescription: string;
  personaId: string;
  personaLabel: string;
  personaKey: 'skeptical_cfo' | 'strict_buyer' | 'tech_director';
  difficulty: 'facil' | 'medio' | 'dificil';
  durationSeconds: number;
  transcript: RoleplayFinishTranscriptMessage[];
  turnEvaluations: RoleplayFinishTurnEvaluation[];
}

export interface RoleplaySessionEvaluation {
  sessionId: string | null;
  overallScore: number;
  clarityScore: number;
  objectionHandlingScore: number;
  closingScore: number;
  strengths: string[];
  improvements: string[];
  summary: string;
}

export interface RoleplaySessionHistoryItem {
  id: string;
  personaId: string;
  personaLabel: string;
  difficulty: 'facil' | 'medio' | 'dificil';
  durationSeconds: number;
  overallScore: number;
  clarityScore: number;
  objectionHandlingScore: number;
  closingScore: number;
  strengths: string[];
  improvements: string[];
  summary: string;
  createdAt: Date;
}

/** Quantas sessões a tela de histórico carrega ao montar — mesmo raciocínio de HISTORY_LIMIT em
 *  assistant-history.service.ts: teto fixo para não devolver a tabela inteira do usuário. */
const HISTORY_LIMIT = 20;

const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u00ad]/g;
export function cleanRoleplayCopyText(value: unknown): string {
  return typeof value === 'string'
    ? value.normalize('NFKC').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim()
    : '';
}
function cleanFreeText(value: unknown): string {
  return typeof value === 'string' ? value.normalize('NFKC').replace(INVISIBLE, '').trim() : '';
}
function requireText(value: unknown, field: string): string {
  const clean = cleanRoleplayCopyText(value);
  if (!clean) throw new Error(`${field} é obrigatório`);
  return clean;
}
function domain<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  const clean = cleanRoleplayCopyText(value).toLowerCase() as T;
  if (!allowed.includes(clean)) throw new Error(`${field} inválido`);
  return clean;
}
function cleanList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(cleanFreeText).filter(Boolean))];
}

/**
 * Parecer técnico de fim de ligação do Roleplay (chamado por
 * POST /api/intelligence/roleplay/finish, consumido por RoleplayHub.finishCall no frontend): chama
 * a IA (generateRoleplayEvaluation, mesmo motor `invokeStructured` já usado pelos turnos em
 * produção) e persiste a sessão completa.
 *
 * Vive em intelligence/ (não em features/roleplay/) pelo mesmo motivo de
 * assistant-history.service.ts: é persistência de sessão de IA de uma tela de outra feature, e
 * `no-cross-feature-imports` (.dependency-cruiser.cjs) proíbe features/roleplay/ importar
 * internals de features/intelligence/ (o gerador do Studio) diretamente — a composição entre
 * features tem que passar por src/shared/ ou por chamada HTTP à rota, nunca por import direto.
 *
 * roleplay/AGENTS.md: "estados de simulação e falhas de IA são explícitos e testados" — uma falha
 * da IA aqui propaga (nunca fabrica nota/feedback), mesmo raciocínio já aplicado em
 * RoleplayAiService.evaluateSession. Só a ESCRITA no banco é best-effort (mesmo padrão de
 * appendAssistantTurn logo acima neste diretório): o parecer já foi computado e entregue ao
 * vendedor, então uma falha de persistência não deve derrubar a resposta — só a sobrevivência a
 * reload/histórico é perdida, sinalizada com `sessionId: null`.
 */
export async function finishRoleplaySession(
  input: RoleplayFinishInput,
): Promise<RoleplaySessionEvaluation> {
  const organizationId = requireText(input.organizationId, 'organizationId');
  const userId = requireText(input.userId, 'userId');
  const brand = domain(input.brand, ['geral'] as const, 'brand');
  const brandName = cleanFreeText(input.brandName);
  const brandDescription = cleanFreeText(input.brandDescription);
  if (!brandName || !brandDescription)
    throw new Error('brandName/brandDescription são obrigatórios');
  const personaId = requireText(input.personaId, 'personaId');
  const personaLabel = cleanFreeText(input.personaLabel) || 'Persona sem nome';
  const personaKey = domain(
    input.personaKey,
    ['skeptical_cfo', 'strict_buyer', 'tech_director'] as const,
    'personaKey',
  );
  const difficulty = domain(input.difficulty, ['facil', 'medio', 'dificil'] as const, 'difficulty');
  const transcript = (input.transcript ?? [])
    .map((message) => {
      const senderClean = cleanRoleplayCopyText(message?.sender).toLowerCase();
      const sender =
        senderClean === 'user' || senderClean === 'sdr'
          ? ('user' as const)
          : senderClean === 'bot' || senderClean === 'buyer'
            ? ('bot' as const)
            : null;
      const text = cleanFreeText(message?.text);
      return sender && text ? { sender, text } : null;
    })
    .filter((m): m is RoleplayFinishTranscriptMessage => m !== null);
  if (!transcript.length) throw new Error('transcript é obrigatório');
  const turnEvaluations = (input.turnEvaluations ?? [])
    .map((turn) => ({ ...turn, feedback: cleanFreeText(turn?.feedback) }))
    .filter((turn) => turn.feedback);

  const rawEvaluation = await generateRoleplayEvaluation({
    kind: 'roleplay_evaluation',
    brand: { name: brandName, description: brandDescription },
    inputs: {
      persona: personaKey,
      difficulty,
      transcript: transcript.map((message) => ({
        sender: message.sender === 'user' ? 'sdr' : 'buyer',
        text: message.text,
      })),
    },
  });
  const evaluation = {
    ...rawEvaluation,
    strengths: cleanList(rawEvaluation.strengths),
    improvements: cleanList(rawEvaluation.improvements),
    summary: cleanFreeText(rawEvaluation.summary) || 'Sem resumo da avaliação.',
  };

  let sessionId: string | null = null;
  try {
    const session = await prisma.roleplaySession.create({
      data: {
        organizationId,
        userId,
        brand,
        personaId,
        personaLabel,
        difficulty,
        durationSeconds: input.durationSeconds,
        transcript: transcript as unknown as Prisma.InputJsonValue,
        turnEvaluations: turnEvaluations as unknown as Prisma.InputJsonValue,
        overallScore: evaluation.overallScore,
        clarityScore: evaluation.clarityScore,
        objectionHandlingScore: evaluation.objectionHandlingScore,
        closingScore: evaluation.closingScore,
        strengths: evaluation.strengths as unknown as Prisma.InputJsonValue,
        improvements: evaluation.improvements as unknown as Prisma.InputJsonValue,
        summary: evaluation.summary,
      },
    });
    sessionId = cleanRoleplayCopyText(session.id) || session.id;
  } catch (err: any) {
    logger.warn(
      { err, organizationId, userId },
      'Falha ao persistir sessão de roleplay (o parecer técnico já foi entregue ao usuário).',
    );
  }

  return { sessionId, ...evaluation };
}

/**
 * Histórico de ligações do Roleplay para a tela `/app/roleplay` — as sessões já eram persistidas
 * por finishRoleplaySession, mas até agora não havia nenhuma rota para reler o que foi salvo (a
 * tela mostrava o parecer técnico uma vez e ele sumia ao sair da tela ou trocar de marca). Escopado
 * por usuário + marca, mesmo raciocínio de listAssistantHistory: é treino pessoal do vendedor, não
 * um documento de equipe, e cada marca tem personas/playbook distintos.
 */
export async function listRoleplaySessions(
  organizationIdInput: string,
  userIdInput: string,
  brandInput: PlaybookKey,
): Promise<RoleplaySessionHistoryItem[]> {
  const organizationId = cleanRoleplayCopyText(organizationIdInput);
  const userId = cleanRoleplayCopyText(userIdInput);
  const brand = cleanRoleplayCopyText(brandInput).toLowerCase();
  if (!organizationId || !userId || brand !== 'geral') return [];
  const rows = await prisma.roleplaySession.findMany({
    where: { organizationId, userId, brand },
    orderBy: { createdAt: 'desc' },
    take: HISTORY_LIMIT,
  });
  const seen = new Set<string>();
  const items: RoleplaySessionHistoryItem[] = [];
  for (const row of rows) {
    const id = cleanRoleplayCopyText(row.id) || row.id;
    if (seen.has(id)) continue;
    seen.add(id);
    const difficultyClean = cleanRoleplayCopyText(row.difficulty).toLowerCase();
    items.push({
      id,
      personaId: cleanRoleplayCopyText(row.personaId) || row.personaId,
      personaLabel: cleanFreeText(row.personaLabel) || 'Persona sem nome',
      difficulty: (['facil', 'medio', 'dificil'].includes(difficultyClean)
        ? difficultyClean
        : 'medio') as 'facil' | 'medio' | 'dificil',
      durationSeconds: row.durationSeconds,
      overallScore: row.overallScore,
      clarityScore: row.clarityScore,
      objectionHandlingScore: row.objectionHandlingScore,
      closingScore: row.closingScore,
      strengths: cleanList(row.strengths),
      improvements: cleanList(row.improvements),
      summary: cleanFreeText(row.summary) || 'Sem resumo da avaliação.',
      createdAt: row.createdAt,
    });
  }
  return items;
}
