import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { cleanAndParseJson, getAiModel, logAiUsage } from '../../../lib/ai/gateway.js';
import {
  buildUntrustedContext,
  UNTRUSTED_FIELD_SYSTEM_NOTICE,
} from '../../../lib/ai/guardrails/prompt-isolation.js';
import { logger } from '../../../lib/logger.js';

export interface RoleplayPersona {
  name: string;
  role: string;
  companyProfile: string;
  difficulty: 'Fácil' | 'Médio' | 'Difícil' | 'Extremo';
  mainObjection: string;
  personality: string;
}

export interface RoleplayTurnInput {
  persona: RoleplayPersona;
  history: Array<{ sender: 'user' | 'persona'; text: string }>;
  userMessage: string;
  qualificationCriteria?: string[];
  objections?: string[];
}

export interface RoleplayTurnOutput {
  personaReply: string;
  currentLeadInterest: number; // 0 a 100
  objectionRaised?: string;
  coachingTip?: string;
  isDealClosed: boolean;
  isDealLost: boolean;
}

export interface RoleplayEvaluationResult {
  overallScore: number; // 0 a 100
  strengths: string[];
  weaknesses: string[];
  objectionHandlingScore: number;
  clarityScore: number;
  closingAttemptScore: number;
  actionableFeedback: string;
}

/**
 * Saída da IA é texto não confiável (FIX-PLAYBOOKS-46): nota/interesse
 * textuais em variante fullwidth (`８５`, `４５,５`) persistiam como string —
 * a média SPIN do chamador concatenava em vez de somar —, `isDealClosed:
 * "false"` em string é truthy e fechava o negócio simulado, réplica
 * só-invisível passava como turno válido e força nas duas grafias duplicava.
 * Número textual em variante vira número limitado a 0–100; booleano textual
 * casa true/false na forma limpa (qualquer outra coisa é false, nunca
 * fechamento por truthiness); texto livre preserva a grafia e perde só o
 * invisível; saída sem campo obrigatório real lança — falha explícita da
 * IA (roleplay/AGENTS.md), nunca nota/réplica fabricada.
 */
const INVISIBLE_COPY_CHARS = /[\u200B-\u200D\uFEFF\u00AD]/g;
function cleanCopyText(value: unknown): string {
  return typeof value === 'string'
    ? value.normalize('NFKC').replace(INVISIBLE_COPY_CHARS, '').trim()
    : '';
}
function cleanFreeText(value: unknown): string {
  return typeof value === 'string' ? value.replace(INVISIBLE_COPY_CHARS, '').trim() : '';
}
function cleanScore(value: unknown): number | null {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && cleanCopyText(value)
        ? Number(cleanCopyText(value).replace(',', '.'))
        : Number.NaN;
  return Number.isFinite(parsed) ? Math.min(100, Math.max(0, parsed)) : null;
}
function cleanBoolean(value: unknown): boolean {
  return value === true || cleanCopyText(value).toLowerCase() === 'true';
}
function cleanFreeTextList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  return values
    .map((value) => cleanFreeText(value))
    .filter((value) => {
      const key = cleanCopyText(value).toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
function isUserSender(sender: unknown): boolean {
  return cleanCopyText(sender).toLowerCase() === 'user';
}

function normalizeTurnOutput(raw: unknown): RoleplayTurnOutput {
  const data = (raw ?? {}) as Record<string, unknown>;
  const personaReply = cleanFreeText(data.personaReply);
  const currentLeadInterest = cleanScore(data.currentLeadInterest);
  if (!personaReply || currentLeadInterest === null) {
    throw new Error('Saída da IA do roleplay sem réplica/interesse válidos.');
  }
  return {
    personaReply,
    currentLeadInterest,
    objectionRaised: cleanFreeText(data.objectionRaised) || undefined,
    coachingTip: cleanFreeText(data.coachingTip) || undefined,
    isDealClosed: cleanBoolean(data.isDealClosed),
    isDealLost: cleanBoolean(data.isDealLost),
  };
}

function normalizeEvaluation(raw: unknown): RoleplayEvaluationResult {
  const data = (raw ?? {}) as Record<string, unknown>;
  const overallScore = cleanScore(data.overallScore);
  const objectionHandlingScore = cleanScore(data.objectionHandlingScore);
  const clarityScore = cleanScore(data.clarityScore);
  const closingAttemptScore = cleanScore(data.closingAttemptScore);
  const actionableFeedback = cleanFreeText(data.actionableFeedback);
  if (
    overallScore === null ||
    objectionHandlingScore === null ||
    clarityScore === null ||
    closingAttemptScore === null ||
    !actionableFeedback
  ) {
    throw new Error('Saída da IA do roleplay sem avaliação válida.');
  }
  return {
    overallScore,
    strengths: cleanFreeTextList(data.strengths),
    weaknesses: cleanFreeTextList(data.weaknesses),
    objectionHandlingScore,
    clarityScore,
    closingAttemptScore,
    actionableFeedback,
  };
}

export class RoleplayAiService {
  async simulateCustomerResponse(input: RoleplayTurnInput): Promise<RoleplayTurnOutput> {
    const model = getAiModel('local-llama3', 0.7, 'roleplay-sim');
    const startTime = Date.now();

    // System prompt 100% estático: persona/objeções/critérios (texto livre) vão na HumanMessage,
    // em fences sanitizados (buildUntrustedContext) — nada de entrada de usuário no canal system.
    const systemPrompt = `Você é um ator de IA simulando um cliente real em um treinamento de vendas (Roleplay B2B).

${UNTRUSTED_FIELD_SYSTEM_NOTICE}

Você deve interpretar a persona descrita nos blocos persona_* da mensagem do usuário.

Regras da Simulação:
- Responda como a persona responderia no dia a dia: ocupado, pragmático, questionando valor e ROI.
- Não facilite demais se a dificuldade for Alta/Extrema.
- Se o vendedor fizer boas perguntas abertas e demonstrar valor, aumente o interesse (currentLeadInterest).
- Se o vendedor for insistente, genérico ou falar só de produto sem ouvir a dor, aumente a resistência.

Retorne SEMPRE e APENAS um JSON válido no formato:
{
  "personaReply": "Sua resposta falada em 1ª pessoa...",
  "currentLeadInterest": 45,
  "objectionRaised": "Preço muito alto comparado ao concorrente atual",
  "coachingTip": "Dica rápida para o vendedor no próximo turno",
  "isDealClosed": false,
  "isDealLost": false
}`;

    try {
      const formattedHistory = input.history
        .map((h) => `${isUserSender(h.sender) ? 'Vendedor' : input.persona.name}: ${h.text}`)
        .join('\n');
      const response = await model.invoke([
        new SystemMessage(systemPrompt),
        new HumanMessage(
          `${buildUntrustedContext({
            persona_nome: input.persona.name,
            persona_cargo: input.persona.role,
            persona_perfil_empresa: input.persona.companyProfile,
            persona_nivel_dificuldade: input.persona.difficulty,
            persona_objecao_principal: input.persona.mainObjection,
            persona_personalidade: input.persona.personality,
            objecoes_adicionais: input.objections,
            criterios_qualificacao: input.qualificationCriteria,
          })}\n\n${buildUntrustedContext({
            historico_conversa: formattedHistory,
            ultima_fala_vendedor: input.userMessage,
          })}`,
        ),
      ]);

      await logAiUsage({
        model: response.response_metadata.model,
        usage: response.response_metadata.tokenUsage,
        latencyMs: Date.now() - startTime,
        promptId: 'roleplay-turn',
      });

      return normalizeTurnOutput(cleanAndParseJson<unknown>(response.content));
    } catch (error: any) {
      // roleplay/AGENTS.md: "Simulação nunca deve afirmar que executou ação real" e "estados
      // de simulação e falhas de IA são explícitos e testados". Antes, uma falha do provedor
      // (timeout, JSON inválido) devolvia uma réplica de persona genérica fixa com
      // `currentLeadInterest: 50` e `success: true` na rota — o vendedor treinando via
      // /api/intelligence/suite/roleplay/turn via a simulação "responder" normalmente sem
      // nenhum sinal de que a IA não rodou de fato. Propaga o erro (mesmo padrão já usado por
      // `studio/generators/roleplay.ts`, o gerador real usado pela tela principal de roleplay)
      // para a rota devolver `success: false` e o consumidor tratar como falha explícita, não
      // como um turno de simulação válido.
      logger.error({ err: error }, 'Erro no turno de roleplay');
      throw error;
    }
  }

  async evaluateSession(
    persona: RoleplayPersona,
    history: Array<{ sender: 'user' | 'persona'; text: string }>,
    matrixContext?: {
      qualificationCriteria?: string[];
      objections?: string[];
    },
  ): Promise<RoleplayEvaluationResult> {
    const model = getAiModel('local-llama3-fast', 0.2, 'roleplay-eval');
    const startTime = Date.now();

    const systemPrompt = `Você é um Diretor Comercial e Coach de Vendas B2B de Elite.

${UNTRUSTED_FIELD_SYSTEM_NOTICE}

Avalie o desempenho completo do vendedor no roleplay simulado contra a persona descrita na mensagem do usuário.

Critérios de Avaliação:
1. Rapport e Escuta Ativa
2. Investigação de Dores e Perguntas Abertas (Metodologia SPIN/Sandler)
3. Contorno da Objeção Principal (campo persona_objecao_principal)
4. Firmeza no Call to Action / Fechamento de Próximo Passo

Retorne SEMPRE e APENAS um JSON válido no formato:
{
  "overallScore": 78,
  "strengths": ["Boa investigação da frota", "Não gaguejou ao falar de preço"],
  "weaknesses": ["Demorou para fazer a pergunta de fechamento"],
  "objectionHandlingScore": 80,
  "clarityScore": 85,
  "closingAttemptScore": 70,
  "actionableFeedback": "Parágrafo detalhado com o plano de ação prático de melhoria para o vendedor."
}`;

    try {
      const formattedHistory = history
        .map((h) => `${isUserSender(h.sender) ? 'Vendedor' : persona.name}: ${h.text}`)
        .join('\n');
      const response = await model.invoke([
        new SystemMessage(systemPrompt),
        new HumanMessage(
          `${buildUntrustedContext({
            persona_nome: persona.name,
            persona_cargo: persona.role,
            persona_nivel_dificuldade: persona.difficulty,
            persona_objecao_principal: persona.mainObjection,
            objecoes_playbook: matrixContext?.objections,
            criterios_qualificacao: matrixContext?.qualificationCriteria,
          })}\n\nTranscrição Completa do Treinamento:\n${buildUntrustedContext({ transcricao: formattedHistory })}`,
        ),
      ]);

      await logAiUsage({
        model: response.response_metadata.model,
        usage: response.response_metadata.tokenUsage,
        latencyMs: Date.now() - startTime,
        promptId: 'roleplay-eval',
      });

      return normalizeEvaluation(cleanAndParseJson<unknown>(response.content));
    } catch (error: any) {
      // Mesmo raciocínio de simulateCustomerResponse acima: uma avaliação fabricada
      // (overallScore: 75 fixo, elogios genéricos) quando a IA falhou é pior que nenhuma
      // avaliação — o vendedor recebe uma nota e feedback que nunca vieram de uma leitura real
      // da própria sessão. Propaga o erro para o chamador tratar como falha explícita.
      logger.error({ err: error }, 'Erro ao avaliar sessão de roleplay');
      throw error;
    }
  }
}
