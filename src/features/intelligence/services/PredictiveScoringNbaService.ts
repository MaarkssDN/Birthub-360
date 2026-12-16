import {
  cleanAndParseJson,
  generateEmbedding,
  getAiModel,
  litellmProvider,
  logAiUsage,
} from '../../../lib/ai/gateway.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import {
  searchSimilarWonDealsInQdrant,
  VECTOR_DIMENSION,
} from '../../../lib/qdrant/funnelVectorStore.ts';
import type { NextBestActionResult } from '../../activities/services/next-best-action.service.js';
import {
  computeLookalikeScore,
  type LookalikeScoreResult,
} from '../../prospecting/services/lookalike-scoring.service.js';
import type {
  NextBestActionData,
  PredictiveScoreData,
} from '../components/PredictiveScoringNbaCard.js';

export interface PredictiveLeadScoreResult {
  leadId: string;
  organizationId: string;
  predictiveScore: number;
  fitScore: number;
  qdrantVectorScore: number | null;
  pgvectorLookalikeScore: number | null;
  qdrantMatchesCount: number;
  confidence: number;
  modelVersion: string;
  calculatedAt: number;
}

export interface PredictiveNbaParams {
  leadId: string;
  organizationId: string;
  leadName: string;
  companyName?: string;
  stage: string;
  recentNotes?: string;
  lastInteractionDaysAgo?: number;
}

/** Origem da Next Best Action devolvida pelo caminho preditivo (R-Q6-4B). */
export type PredictiveNbaSource = 'ai' | 'deterministic';

/**
 * Retorno do caminho preditivo do NBA: o contrato do serviço irmão
 * (`NextBestActionResult`) + o marcador honesto de origem. O caminho de IA
 * retorna `source: 'ai'`; o fallback determinístico, `'deterministic'`.
 */
export type PredictiveNextBestActionResult = NextBestActionResult & {
  source: PredictiveNbaSource;
};

/** Motivo do fallback determinístico, registrado em `logger.warn`. */
export type DeterministicFallbackReason = 'no-engine' | 'engine-failed';

/**
 * Resolve o motivo do fallback a partir do erro do motor.
 *
 * - `engineAttempted === true` (LiteLLM configurado e tentado, ou o gateway
 *   tentado após ele): um motor existia e falhou → `'engine-failed'`.
 * - Caso contrário, o `getAiModel` distingue os dois casos na própria
 *   mensagem (`chat-model.ts`, `buildExhaustedProvidersError`): sem nenhum
 *   provedor configurado a mensagem é `Nenhum motor de IA configurado...` →
 *   `'no-engine'`; com provedores configurados mas indisponíveis, `'engine-failed'`.
 */
export function resolveDeterministicFallbackReason(
  err: unknown,
  engineAttempted: boolean,
): DeterministicFallbackReason {
  if (engineAttempted) {
    return 'engine-failed';
  }
  return err instanceof Error && err.message.startsWith('Nenhum motor de IA configurado')
    ? 'no-engine'
    : 'engine-failed';
}

/**
 * Fallback determinístico do NBA (R-Q6-4B). Puro e testável: só usa os inputs
 * (`leadName`, `companyName`, `stage`, `recentNotes`, `lastInteractionDaysAgo`).
 *
 * Regras derivadas SÓ das fontes autorizadas — nenhum dado inventado:
 *
 * (a) `LEAD_STATUS` (`src/lib/zod.ts:25-60`): as classes de estágio abaixo usam
 *     exatamente os valores do enum.
 * (b) Regras do system prompt do serviço irmão
 *     (`next-best-action.service.ts:17-24`): revisão/desconto em proposta →
 *     `proposal_revision`; cliente sumido sem responder há dias → `whatsapp`;
 *     reunião pendente de confirmação/preparação → `meeting`.
 * (c) Fallback genérico do irmão (catch em `next-best-action.service.ts`):
 *     follow-up, `task`, `Média`, 2 dias, `summaryBulletPoints` com trecho da
 *     nota (até 100 chars).
 *
 * Classes de estágio:
 * - Proposta Enviada → `proposal_revision`, 1 dia — fonte (b).
 * - Reunião Agendada, Call/Visita Agendada → `meeting`, 1 dia — fonte (b).
 * - Lead Recebido, Cadência Iniciada, Qualificação (SDR) → `whatsapp`, 1 dia —
 *   fonte (b): nestes estágios iniciais o próximo passo é o contato direto,
 *   o mesmo canal da regra "cliente sem responder há dias".
 * - Piloto VTECH, Piloto Birthub 360 Profile, Piloto Logística → `task`,
 *   2 dias — fonte (c): nenhuma regra do irmão cobre piloto em andamento.
 * - Convertido em Oportunidade, Nova Oportunidade → `task`, 2 dias — fonte (c).
 * - Estágios terminais (Lead Desqualificado, pilotos concluídos/cancelados,
 *   Negócios Perdidos/Ganhos) e estágio desconhecido → fallback genérico do
 *   irmão, literal (c): não há próxima ação comercial a derivar de um lead
 *   encerrado, e um estágio fora do enum não admite regra por estágio.
 *
 * Regra transversal (todas as classes vivas, exceto o genérico literal):
 * sem interação há >= 7 dias → risco de esfriamento (`keyRiskDetected`) e
 * prioridade elevada para `Alta`. `summaryBulletPoints` só contém fatos dos
 * inputs (etapa, dias desde a última interação, trecho da nota com até
 * 100 chars, como o irmão). Não há `suggestedMessageTemplate` no fallback —
 * o irmão também não gera template no caminho genérico — e `logAiUsage` NÃO
 * é chamado aqui (zero tokens usados).
 */
export function buildDeterministicNextBestAction(
  params: PredictiveNbaParams,
): PredictiveNextBestActionResult {
  const daysAgo = params.lastInteractionDaysAgo ?? 0;
  const coolingOff = daysAgo >= 7;

  const bullets: string[] = [`Etapa no funil: ${params.stage}.`];
  if (params.lastInteractionDaysAgo !== undefined) {
    bullets.push(`Última interação há ${params.lastInteractionDaysAgo} dias.`);
  }
  const noteExcerpt = params.recentNotes?.trim()
    ? params.recentNotes.trim().slice(0, 100)
    : undefined;
  if (noteExcerpt) {
    bullets.push(`Nota: ${noteExcerpt}`);
  }

  // Base das classes vivas: prioridade Média, elevada para Alta quando há
  // risco de esfriamento (>= 7 dias sem interação).
  const liveBase = {
    priority: (coolingOff ? 'Alta' : 'Média') as NextBestActionResult['priority'],
    keyRiskDetected: coolingOff
      ? `Sem interação há ${daysAgo} dias — risco de esfriamento do lead.`
      : undefined,
    summaryBulletPoints: bullets,
    source: 'deterministic' as const,
  };

  switch (params.stage) {
    case 'Proposta Enviada':
      return {
        ...liveBase,
        recommendedAction: `Fazer follow-up da proposta enviada para ${params.leadName} e verificar se há revisão ou desconto a negociar.`,
        actionType: 'proposal_revision',
        suggestedDueDateDays: 1,
      };
    case 'Reunião Agendada':
    case 'Call/Visita Agendada':
      return {
        ...liveBase,
        recommendedAction: `Confirmar a reunião agendada com ${params.leadName} e preparar os pontos da conversa.`,
        actionType: 'meeting',
        suggestedDueDateDays: 1,
      };
    case 'Lead Recebido':
    case 'Cadência Iniciada':
    case 'Qualificação (SDR)':
      return {
        ...liveBase,
        recommendedAction: `Entrar em contato direto com ${params.leadName} por WhatsApp para retomar a conversa.`,
        actionType: 'whatsapp',
        suggestedDueDateDays: 1,
      };
    case 'Piloto VTECH':
    case 'Piloto Birthub 360 Profile':
    case 'Piloto Logística':
      return {
        ...liveBase,
        recommendedAction: `Fazer follow-up do piloto em andamento com ${params.leadName}.`,
        actionType: 'task',
        suggestedDueDateDays: 2,
      };
    case 'Convertido em Oportunidade':
    case 'Nova Oportunidade':
      return {
        ...liveBase,
        recommendedAction: `Avançar a oportunidade de ${params.leadName}: registrar os próximos passos com o cliente.`,
        actionType: 'task',
        suggestedDueDateDays: 2,
      };
    default:
      // Estágio terminal ou desconhecido: fallback genérico do irmão, literal.
      return {
        recommendedAction: 'Fazer follow-up com o cliente sobre os pontos conversados.',
        actionType: 'task',
        priority: 'Média',
        suggestedDueDateDays: 2,
        summaryBulletPoints: noteExcerpt ? [noteExcerpt] : bullets,
        source: 'deterministic',
      };
  }
}

const VALID_NBA_ACTION_TYPES: ReadonlySet<string> = new Set([
  'task',
  'meeting',
  'email',
  'whatsapp',
  'proposal_revision',
  'escalation',
]);

const VALID_NBA_PRIORITIES: ReadonlySet<string> = new Set(['Alta', 'Média', 'Baixa']);

/**
 * `actionType` → canal do card. Mapeamento documentado:
 * - `whatsapp`/`email`/`meeting` → o próprio canal (identidade).
 * - `proposal_revision` → `email`: proposta/revisão é documento escrito.
 * - `escalation` → `phone`: escalação exige contato imediato por voz.
 * - `task` → `whatsapp`: tarefa genérica de follow-up → contato direto
 *   (mesma regra do irmão: cliente sem responder há dias → `whatsapp`).
 */
const NBA_ACTION_TYPE_TO_CHANNEL: Record<
  NextBestActionResult['actionType'],
  NextBestActionData['recommendedChannel']
> = {
  whatsapp: 'whatsapp',
  email: 'email',
  meeting: 'meeting',
  proposal_revision: 'email',
  escalation: 'phone',
  task: 'whatsapp',
};

const NBA_PRIORITY_TO_URGENCY: Record<
  NextBestActionResult['priority'],
  NextBestActionData['urgency']
> = {
  Alta: 'alta',
  Média: 'media',
  Baixa: 'baixa',
};

/**
 * Compatibiliza a saída do serviço preditivo com o contrato do card
 * (`NextBestActionData`) — ponto de enforcement do contrato: o card nunca
 * mais recebe `urgency: undefined`.
 *
 * - `action` = `recommendedAction`; `rationale` = `summaryBulletPoints`
 *   unidos por ` • `, com `keyRiskDetected` acrescentado quando houver
 *   (`Risco: ...`); sem bullets nem risco, `rationale` = `action`.
 * - `recommendedChannel` por `actionType` (tabela acima); `urgency` por
 *   `priority`; `suggestedMessageTemplate` repassado; `leadId` dos params;
 *   `source` repassado.
 * - Normalização da saída da IA: `actionType`/`priority` fora das uniões
 *   caem nos defaults `task`/`Média`; `recommendedAction` vazio/ausente →
 *   fallback determinístico (a ação é derivada dos inputs, não inventada).
 */
export function mapPredictiveNbaToCardData(
  result: PredictiveNextBestActionResult,
  params: PredictiveNbaParams,
): NextBestActionData {
  const action = result.recommendedAction?.trim();
  if (!action) {
    return mapPredictiveNbaToCardData(buildDeterministicNextBestAction(params), params);
  }

  const actionType = VALID_NBA_ACTION_TYPES.has(result.actionType) ? result.actionType : 'task';
  const priority = VALID_NBA_PRIORITIES.has(result.priority) ? result.priority : 'Média';

  const bullets = Array.isArray(result.summaryBulletPoints)
    ? result.summaryBulletPoints.filter(
        (bullet): bullet is string => typeof bullet === 'string' && bullet.trim().length > 0,
      )
    : [];
  const rationaleParts = [...bullets];
  if (result.keyRiskDetected?.trim()) {
    rationaleParts.push(`Risco: ${result.keyRiskDetected.trim()}`);
  }
  const rationale = rationaleParts.length > 0 ? rationaleParts.join(' • ') : action;

  return {
    leadId: params.leadId,
    action,
    rationale,
    recommendedChannel: NBA_ACTION_TYPE_TO_CHANNEL[actionType],
    urgency: NBA_PRIORITY_TO_URGENCY[priority],
    suggestedMessageTemplate: result.suggestedMessageTemplate,
    source: result.source,
  };
}

/**
 * Temperatura do score preditivo — PRECEDENTE, não decisão desta frente:
 * `calculateLeadScore` (`src/features/crm/domain/leadScoreCalculator.ts`)
 * usa exatamente estes limiares sobre um score 0–100 com o mesmo vocabulário
 * ('Quente' | 'Morno' | 'Frio'): >= 70 Quente, >= 40 Morno, < 40 Frio.
 * Aplicados aqui ao `finalPredictiveScore` (a mesma escala 0–100).
 */
export function resolvePredictiveScoreTemperature(
  finalPredictiveScore: number,
): PredictiveScoreData['temperature'] {
  if (finalPredictiveScore >= 70) {
    return 'Quente';
  }
  if (finalPredictiveScore >= 40) {
    return 'Morno';
  }
  return 'Frio';
}

/**
 * Recompõe a similaridade vetorial (lookalike) a partir dos dois scores do
 * resultado, com EXATAMENTE a mesma ponderação que `computePredictiveScore`
 * usa (§3 do serviço): Qdrant 0.6 / pgvector 0.4, renormalizada pelo peso
 * disponível — com só um dos dois presentes, o resultado é o próprio score;
 * sem nenhum, 0 (nenhuma similaridade medida — o card exige `number`, e 0 é
 * o valor honesto, não um chute: não há evidência vetorial a reportar).
 */
export function resolveLookalikeSimilarityScore(result: PredictiveLeadScoreResult): number {
  let contribution = 0;
  let weight = 0;
  if (result.qdrantVectorScore !== null) {
    contribution += result.qdrantVectorScore * 0.6;
    weight += 0.6;
  }
  if (result.pgvectorLookalikeScore !== null) {
    contribution += result.pgvectorLookalikeScore * 0.4;
    weight += 0.4;
  }
  return weight > 0 ? Math.round(contribution / weight) : 0;
}

/**
 * Insights SÓ com fatos do `PredictiveLeadScoreResult` — nenhuma frase
 * inventada: banda do fit, matches Qdrant (negócios ganhos similares, cf.
 * `searchSimilarWonDealsInQdrant`), scores vetoriais medidos, ausência de
 * evidência vetorial (quando os dois scores são nulos — caso em que o
 * `predictiveScore` é só o fit, cf. §3 do serviço) e confiança/modelo.
 */
export function buildPredictiveScoreInsights(result: PredictiveLeadScoreResult): string[] {
  const insights: string[] = [];
  if (result.fitScore >= 70) {
    insights.push(`Fit firmográfico alto (${result.fitScore}/100).`);
  } else if (result.fitScore < 40) {
    insights.push(`Fit firmográfico baixo (${result.fitScore}/100).`);
  }
  if (result.qdrantMatchesCount > 0) {
    insights.push(
      result.qdrantMatchesCount === 1
        ? '1 negócio ganho similar no histórico (Qdrant).'
        : `${result.qdrantMatchesCount} negócios ganhos similares no histórico (Qdrant).`,
    );
  }
  if (result.qdrantVectorScore !== null) {
    insights.push(`Similaridade vetorial Qdrant: ${result.qdrantVectorScore}/100.`);
  }
  if (result.pgvectorLookalikeScore !== null) {
    insights.push(`Similaridade lookalike (pgvector): ${result.pgvectorLookalikeScore}/100.`);
  }
  if (result.qdrantVectorScore === null && result.pgvectorLookalikeScore === null) {
    insights.push('Sem similaridade vetorial medida — score baseado só no fit firmográfico.');
  }
  insights.push(
    `Confiança do modelo: ${Math.round(result.confidence * 100)}% (modelo ${result.modelVersion}).`,
  );
  return insights;
}

/**
 * Compatibiliza a saída de `computePredictiveScore` com o contrato do card
 * (`PredictiveScoreData`) — a outra metade do alinhamento de contrato da
 * R-Q6-4B (a #22 já faz o mesmo para o NBA via `mapPredictiveNbaToCardData`).
 * Sem este mapper a rota #21 devolvia o `PredictiveLeadScoreResult` cru, sem
 * `insights`/`finalPredictiveScore`/`temperature`, e o card quebrava em
 * `scoreData.insights.length` ao abrir qualquer drawer de lead
 * (`RQ6-4B-VERIFICACAO-2.md`, §1.2). Ponto de enforcement do contrato: o
 * card nunca mais recebe `insights: undefined`.
 *
 * - `deterministicIcpScore` = `fitScore`: o fit É o score firmográfico
 *   determinístico — `computePredictiveScore` o lê do lead
 *   (`lead.fitScore ?? 50`) e o §3 do serviço o chama de "Fit firmográfico
 *   determinístico" (50% do score final); o card o rotula "ICP Fit /
 *   Regras de Perfil".
 * - `finalPredictiveScore` = `predictiveScore` (a composição final do serviço).
 * - `lookalikeSimilarityScore` = recomposição 0.6 Qdrant / 0.4 pgvector
 *   (`resolveLookalikeSimilarityScore`, mesma ponderação do §3 do serviço).
 * - `temperature` pelos limiares do `calculateLeadScore` (precedente CRM).
 * - `computedAt` = ISO de `calculatedAt` (epoch ms).
 * - `insights` = só fatos do resultado (`buildPredictiveScoreInsights`).
 */
export function mapPredictiveLeadScoreToCardData(
  result: PredictiveLeadScoreResult,
): PredictiveScoreData {
  return {
    leadId: result.leadId,
    deterministicIcpScore: result.fitScore,
    lookalikeSimilarityScore: resolveLookalikeSimilarityScore(result),
    finalPredictiveScore: result.predictiveScore,
    temperature: resolvePredictiveScoreTemperature(result.predictiveScore),
    insights: buildPredictiveScoreInsights(result),
    computedAt: new Date(result.calculatedAt).toISOString(),
  };
}

export class PredictiveScoringNbaService {
  /**
   * Conecta a busca vetorial Qdrant + pgvector ao funil de vendas para calcular o Lead Scoring preditivo.
   */
  public async computePredictiveScore(
    leadId: string,
    organizationId: string,
  ): Promise<PredictiveLeadScoreResult> {
    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      include: { company: true },
    });

    if (!lead) {
      throw new Error(`Lead ${leadId} não encontrado para a organização ${organizationId}`);
    }

    const fitScore = (lead as any).fitScore ?? 50;
    let qdrantVectorScore: number | null = null;
    let qdrantMatchesCount = 0;
    let pgvectorScore: number | null = null;

    // 1. Busca similaridade vetorial via Qdrant se houver empresa associada
    if (lead.companyId) {
      try {
        const companyText = `${lead.company?.tradeName || ''} | ${lead.company?.segment || ''} | ${lead.company?.cnae || ''}`;
        if (companyText.trim().length > 5) {
          const vector = await generateEmbedding(companyText);
          if (vector.length === VECTOR_DIMENSION) {
            const matches = await searchSimilarWonDealsInQdrant(organizationId, vector, 5);
            if (matches.length > 0) {
              qdrantMatchesCount = matches.length;
              const sum = matches.reduce((acc, m) => acc + m.similarity, 0);
              qdrantVectorScore = Math.round((sum / matches.length) * 100);
            }
          }
        }
      } catch (err: any) {
        logger.warn({ err, leadId }, '[PredictiveScoring] Falha ao consultar Qdrant.');
      }

      // 2. Fallback / Complemento com pgvector lookalike score
      try {
        const lookalikeRes: LookalikeScoreResult | null = await computeLookalikeScore(
          lead.companyId,
          organizationId,
        );
        if (lookalikeRes) {
          pgvectorScore = Math.round(lookalikeRes.score * 100);
        }
      } catch (err: any) {
        logger.warn({ err, leadId }, '[PredictiveScoring] Falha ao consultar pgvector lookalike.');
      }
    }

    // 3. Composição ponderada do Score Preditivo final
    let vectorContribution = 0;
    let vectorWeight = 0;

    if (qdrantVectorScore !== null) {
      vectorContribution += qdrantVectorScore * 0.6;
      vectorWeight += 0.6;
    }
    if (pgvectorScore !== null) {
      vectorContribution += pgvectorScore * 0.4;
      vectorWeight += 0.4;
    }

    const finalVectorScore = vectorWeight > 0 ? vectorContribution / vectorWeight : null;

    // Score final: 50% Fit firmográfico determinístico + 50% Similaridade Vetorial (Qdrant/pgvector)
    const predictiveScore =
      finalVectorScore !== null ? Math.round(fitScore * 0.5 + finalVectorScore * 0.5) : fitScore;

    const confidence = finalVectorScore !== null ? 0.9 : 0.6;

    // Atualiza o lead no banco de dados com o novo score preditivo
    await prisma.lead.update({
      where: { id: leadId, organizationId },
      data: { score: predictiveScore },
    });

    return {
      leadId,
      organizationId,
      predictiveScore,
      fitScore,
      qdrantVectorScore,
      pgvectorLookalikeScore: pgvectorScore,
      qdrantMatchesCount,
      confidence,
      modelVersion: 'v2-predictive-qdrant',
      calculatedAt: Date.now(),
    };
  }

  /**
   * Gera a Next Best Action (NBA) para um lead do funil conectando LiteLLM ao contexto de vendas.
   *
   * Cadeia de degradação (R-Q6-4B): LiteLLM (se configurado) → AI Gateway
   * (`getAiModel`) → fallback determinístico (`buildDeterministicNextBestAction`).
   * Os dois casos de falha do motor — nenhum provedor configurado (`no-engine`)
   * e motor configurado que falha (`engine-failed`) — caem no determinístico
   * com `logger.warn`; `logAiUsage` NÃO é chamado no caminho do fallback
   * (zero tokens usados). O retorno carrega `source: 'ai' | 'deterministic'`.
   */
  public async generateNextBestAction(
    params: PredictiveNbaParams,
  ): Promise<PredictiveNextBestActionResult> {
    const startTime = Date.now();
    const systemPrompt = `Você é o Diretor de Operações de Vendas (RevOps & AI Copilot).
Analise o estado atual do lead no funil de vendas e determine a PRÓXIMA MELHOR AÇÃO (Next Best Action - NBA).
Seja extremamente prático e orientado a fechamento de negócios.

Retorne APENAS um JSON válido no formato:
{
  "recommendedAction": "Ação recomendada em 1 frase",
  "actionType": "task" | "meeting" | "email" | "whatsapp" | "proposal_revision" | "escalation",
  "priority": "Alta" | "Média" | "Baixa",
  "suggestedDueDateDays": 1,
  "suggestedMessageTemplate": "Modelo de mensagem em português",
  "keyRiskDetected": "Risco identificado se houver",
  "summaryBulletPoints": ["Ponto 1", "Ponto 2"]
}`;

    const userPrompt = `Lead: ${params.leadName} (${params.companyName || 'Empresa não informada'})
Etapa no Funil: ${params.stage}
Última interação há: ${params.lastInteractionDaysAgo ?? 0} dias
Anotações/Histórico: ${params.recentNotes || 'Sem anotações recentes.'}`;

    // Tenta primeiro utilizar o LiteLLM provider se estiver configurado
    const litellmAttempted = litellmProvider.isConfigured();
    if (litellmAttempted) {
      try {
        const response: any = await litellmProvider.chatCompletion({
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.2,
          resolvedModel: 'litellm/qwen2.5-coder',
          agentContext: 'predictive-nba',
          timeoutMs: 15000,
        });

        const textContent = response?.choices?.[0]?.message?.content || (response as any)?.content;
        if (textContent) {
          return { ...cleanAndParseJson<NextBestActionResult>(textContent), source: 'ai' };
        }
        // Resposta vazia do LiteLLM: cai no AI Gateway abaixo.
      } catch (err: any) {
        logger.warn(
          { err },
          '[PredictiveNba] LiteLLM indisponível, recorrendo ao AI Gateway padrão.',
        );
      }
    }

    // AI Gateway (OpenAI / Gemini / Ollama). Antes sem try/catch: sem nenhum
    // provedor configurado o `getAiModel` lançava e virava 500. Agora a falha
    // aqui — `getAiModel` ou `model.invoke` — cai no fallback determinístico.
    try {
      const model = getAiModel('local-llama3-fast', 0.2, 'predictive-nba');
      const response = await model.invoke([
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ] as any);

      await logAiUsage({
        model: response.response_metadata?.model ?? 'local-llama3-fast',
        usage: response.response_metadata?.tokenUsage ?? {
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
        },
        latencyMs: Date.now() - startTime,
        promptId: 'predictive-nba',
      });

      return {
        ...cleanAndParseJson<NextBestActionResult>(response.content as string),
        source: 'ai',
      };
    } catch (err: any) {
      const reason = resolveDeterministicFallbackReason(err, litellmAttempted);
      logger.warn(
        { err, reason },
        '[PredictiveNba] Motor de IA indisponível — usando fallback determinístico.',
      );
      return buildDeterministicNextBestAction(params);
    }
  }
}

export const predictiveScoringNbaService = new PredictiveScoringNbaService();
