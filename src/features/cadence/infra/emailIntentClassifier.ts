import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { cleanAndParseJson, getAiModel, logAiUsage } from '../../../lib/ai/gateway.js';
import { redactBasicPii } from '../../../lib/ai/nlp/conversationSummary.js';
import { assertPiiExternalConsent } from '../../../shared/services/aiPiiConsent.service.js';
import { logger } from '../../../lib/logger.js';
import type {
  IntentClassificationResult,
  IntentClassifierPort,
} from '../../../shared/domain/replyTracking.js';

/**
 * Implementação real do `IntentClassifierPort` (CYC-003, onda 26) para réplica de e-mail — mesma
 * extração de sinal (intenção/urgência/objeções/próximo passo) já feita para WhatsApp em
 * `conversation-intelligence.service.ts`, mas chamada a partir do transcript de e-mail que
 * `handleEmailReply` monta (`replyTracking.ts`). Não reaproveita aquele módulo porque ele é
 * amarrado a `WhatsAppMessage`/debounce de fila — aqui a leitura já chega pronta.
 */

const ALLOWED_INTENTS = new Set([
  'alta_intencao_compra',
  'duvida_tecnica',
  'objecao_preco',
  'objecao_outro',
  'sem_interesse',
  'neutro',
]);
const ALLOWED_URGENCY = new Set(['alta', 'media', 'baixa']);

const EXTRACTION_SYSTEM_PROMPT = `Você é um analista de conversas comerciais B2B (logística/gerenciamento de risco de carga, mercado brasileiro). Leia a troca de e-mails entre um vendedor ("Vendedor") e um lead ("Cliente") e extraia sinais REAIS — nunca invente algo que não está no texto. Responda SOMENTE com um JSON válido, sem markdown, no formato exato:
{"intent": "alta_intencao_compra"|"duvida_tecnica"|"objecao_preco"|"objecao_outro"|"sem_interesse"|"neutro", "urgency": "alta"|"media"|"baixa", "objections": string[], "budgetMentioned": boolean, "nextStep": string|null, "summary": string, "confidence": number}
"objections" só objeções REALMENTE ditas pelo cliente (frase curta, em português). "nextStep" é o próximo passo combinado (reunião, envio de proposta, retorno em data) ou null se nada foi combinado. "summary" tem 1-2 frases citando algo real da conversa — nunca genérico. "confidence" é de 0 a 1: sua confiança nesta leitura.`;

/**
 * FIX-CADENCIAS-51 — artefato de cópia na saída da IA (fullwidth/zero-width): `sem_interesse`
 * em variante caía fora do vocabulário e virava `null`, perdendo justamente o sinal de recusa
 * que deve frear a cadência; só-invisível passava como objeção/próximo passo/resumo em branco
 * (`trim()` não remove zero-width). NFKC dobra fullwidth/NBSP e o invisível é removido antes
 * de qualquer casamento — fora do vocabulário/só-invisível segue `null`, sem inventar sinal.
 */
function cleanCopyText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
  return cleaned ? cleaned : null;
}

function parseModelOutput(raw: string): IntentClassificationResult {
  const parsed = cleanAndParseJson<Record<string, unknown>>(raw);
  const intent = cleanCopyText(parsed.intent);
  const urgency = cleanCopyText(parsed.urgency);
  const budget = cleanCopyText(parsed.budgetMentioned);
  const confidenceText = cleanCopyText(parsed.confidence);
  const confidence =
    typeof parsed.confidence === 'number'
      ? parsed.confidence
      : confidenceText !== null && /^[-+]?\d+(?:[.,]\d+)?$/.test(confidenceText)
        ? Number(confidenceText.replace(',', '.'))
        : null;
  return {
    intent: intent !== null && ALLOWED_INTENTS.has(intent) ? intent : null,
    urgency: urgency !== null && ALLOWED_URGENCY.has(urgency) ? urgency : null,
    objections: Array.isArray(parsed.objections)
      ? parsed.objections
          .map((o: unknown) => cleanCopyText(o))
          .filter((o): o is string => o !== null)
          .slice(0, 10)
      : [],
    budgetMentioned: parsed.budgetMentioned === true || budget === 'true',
    nextStep: cleanCopyText(parsed.nextStep),
    summary: cleanCopyText(parsed.summary),
    confidence:
      confidence !== null && Number.isFinite(confidence)
        ? Math.max(0, Math.min(1, confidence))
        : null,
    raw: parsed,
          .filter((o: unknown): o is string => typeof o === 'string')
          .map((o) => redactBasicPii(o.trim()).slice(0, 200))
    budgetMentioned: parsed.budgetMentioned === true,
    nextStep:
      typeof parsed.nextStep === 'string' && parsed.nextStep.trim()
        ? redactBasicPii(parsed.nextStep.trim()).slice(0, 280)
    summary:
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? redactBasicPii(parsed.summary.trim()).slice(0, 500)
      typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : null,
    raw: null, // preenchido abaixo com o sinal sanitizado, nunca a saída crua
  };
}

export const emailIntentClassifier: IntentClassifierPort = {
  async classify(
    transcript: string,
    organizationId?: string,
  ): Promise<IntentClassificationResult> {
    // Mesmo gate LGPD do WhatsApp: sem base legal da organização, o texto
    // do lead não vai ao provedor de IA — resultado neutro, sem invocar modelo.
    try {
      assertPiiExternalConsent(organizationId);
    } catch {
      logger.warn(
        { organizationId: organizationId ?? null },
        'Classificação de réplica de e-mail bloqueada: sem base legal LGPD para IA externa.',
      );
      return {
        intent: null,
        urgency: null,
        objections: [],
        budgetMentioned: false,
        nextStep: null,
        summary: null,
        confidence: null,
        raw: { consentBlocked: true },
      };
    }
    const model = getAiModel('local-llama3', 0.2, 'emailReplyIntelligence');
    const startTime = Date.now();
    const response = await model.invoke([
      new SystemMessage(EXTRACTION_SYSTEM_PROMPT),
      // PII básica redigida antes de qualquer envio ao provedor de IA.
      new HumanMessage(`Conversa:\n${redactBasicPii(transcript)}`),
    ]);

    await logAiUsage({
      model: response.response_metadata.model,
      usage: response.response_metadata.tokenUsage,
      latencyMs: Date.now() - startTime,
    });

    try {
      const result = parseModelOutput(response.content);
      return { ...result, raw: { ...result, raw: undefined } };
    } catch (error: any) {
      logger.warn({ err: error }, 'Falha ao interpretar sinal de réplica de e-mail gerado pela IA');
      return {
        intent: null,
        urgency: null,
        objections: [],
        budgetMentioned: false,
        nextStep: null,
        summary: null,
        confidence: null,
        raw: { parseError: true }, // nunca o texto cru do modelo
      };
    }
  },
};

export const classifyEmailReplyIntent = async (params: {
  organizationId?: string;
  subject?: string;
  body: string;
}): Promise<IntentClassificationResult> => {
  const transcript = `Assunto: ${params.subject || 'Sem assunto'}\nCorpo: ${params.body}`;
  return emailIntentClassifier.classify(transcript, params.organizationId);
};
