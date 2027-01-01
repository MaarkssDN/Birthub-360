import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { cleanAndParseJson, getAiModel, logAiUsage } from '../../../lib/ai/gateway.js';
import { logger } from '../../../lib/logger.js';

export interface MeetingOrCallNote {
  leadOrClientName: string;
  stage: string;
  rawNote: string;
  salesRepName?: string;
}

export interface NextBestActionResult {
  recommendedAction: string;
  actionType: 'task' | 'meeting' | 'email' | 'whatsapp' | 'proposal_revision' | 'escalation';
  priority: 'Alta' | 'Média' | 'Baixa';
  suggestedDueDateDays: number;
  suggestedMessageTemplate?: string;
  keyRiskDetected?: string;
  summaryBulletPoints: string[];
}

const ACTION_TYPES = [
  'task',
  'meeting',
  'email',
  'whatsapp',
  'proposal_revision',
  'escalation',
] as const;
const PRIORITIES: Record<string, NextBestActionResult['priority']> = {
  alta: 'Alta',
  media: 'Média',
  baixa: 'Baixa',
};

/** Rótulo de cópia/IA: NFKC dobra fullwidth/NBSP, invisível sai. */
function cleanCopyLabel(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Texto livre: grafia preservada, só invisível sai. */
function cleanCopyFreeText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u200b-\u200d\ufeff\u00ad]/g, '').trim();
}

function fallbackResult(rawNote: string): NextBestActionResult {
  const bullet = cleanCopyFreeText(rawNote).slice(0, 100);
  return {
    recommendedAction: 'Fazer follow-up com o cliente sobre os pontos conversados.',
    actionType: 'task',
    priority: 'Média',
    suggestedDueDateDays: 2,
    summaryBulletPoints: bullet ? [bullet] : [],
  };
}

/**
 * Saída da IA é texto não confiável (FIX-AGENDA-51): enum/prioridade em
 * variante de cópia casavam fora do domínio e campo só-invisível/quebrado
 * passava como sucesso. Essencial inválido cai no fallback visível.
 */
function cleanGeneratedAction(raw: unknown, rawNote: string): NextBestActionResult {
  if (!raw || typeof raw !== 'object') return fallbackResult(rawNote);
  const data = raw as Record<string, unknown>;
  const recommendedAction = cleanCopyLabel(data.recommendedAction);
  const actionType = cleanCopyLabel(data.actionType).toLowerCase();
  const priorityKey = cleanCopyLabel(data.priority)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const priority = PRIORITIES[priorityKey];
  const daysRaw =
    typeof data.suggestedDueDateDays === 'string'
      ? Number(cleanCopyLabel(data.suggestedDueDateDays))
      : data.suggestedDueDateDays;
  const days = typeof daysRaw === 'number' ? Math.round(daysRaw) : Number.NaN;
  if (
    !recommendedAction ||
    !(ACTION_TYPES as readonly string[]).includes(actionType) ||
    !priority ||
    !Number.isFinite(days) ||
    days < 0 ||
    days > 365
  ) {
    return fallbackResult(rawNote);
  }
  const template = cleanCopyFreeText(data.suggestedMessageTemplate);
  const risk = cleanCopyFreeText(data.keyRiskDetected);
  return {
    recommendedAction,
    actionType: actionType as NextBestActionResult['actionType'],
    priority,
    suggestedDueDateDays: days,
    ...(template ? { suggestedMessageTemplate: template } : {}),
    ...(risk ? { keyRiskDetected: risk } : {}),
    summaryBulletPoints: Array.isArray(data.summaryBulletPoints)
      ? data.summaryBulletPoints.map(cleanCopyFreeText).filter(Boolean)
      : [],
  };
}

export class NextBestActionService {
  async determineNextAction(rawNoteInput: MeetingOrCallNote): Promise<NextBestActionResult> {
    // Entrada de cópia: nome/etapa são rótulo, anotação é texto livre;
    // anotação só-invisível não chama a IA nem vira bullet fantasma.
    const note: MeetingOrCallNote = {
      leadOrClientName: cleanCopyLabel(rawNoteInput.leadOrClientName),
      stage: cleanCopyLabel(rawNoteInput.stage),
      rawNote: cleanCopyFreeText(rawNoteInput.rawNote),
      ...(cleanCopyLabel(rawNoteInput.salesRepName)
        ? { salesRepName: cleanCopyLabel(rawNoteInput.salesRepName) }
        : {}),
    };
    if (!note.rawNote) return fallbackResult('');
    const model = getAiModel('local-llama3-fast', 0.2, 'next-best-action');
    const startTime = Date.now();

    const systemPrompt = `Você é um Gerente de Operações Comerciais (RevOps) de Alta Performance.
Analise o registro/anotação de uma interação comercial recente e defina com precisão cirúrgica o PRÓXIMO MELHOR PASSO (Next Best Action) para o vendedor.
Regras:
1. Identifique compromissos assumidos pelo vendedor ou pelo lead.
2. Defina uma tarefa acionável e objetiva com prazo realista (em dias).
3. Se o vendedor prometeu enviar algo, crie o modelo sugerido do texto.
4. Sinalize se há risco de perda do deal.
5. O actionType DEVE ser um dos seguintes valores exatos: "task", "meeting", "email", "whatsapp", "proposal_revision", "escalation".
   - Se o cliente pediu revisão ou desconto em proposta, use "proposal_revision".
   - Se o cliente sumiu ou está sem responder há dias, use "whatsapp" para contato direto.
   - Se há reunião agendada pendente de confirmação ou preparação, use "meeting".

Retorne SEMPRE e APENAS um JSON válido no formato:
{
  "recommendedAction": "Enviar proposta atualizada com desconto na taxa de adesão",
  "actionType": "proposal_revision",
  "priority": "Alta",
  "suggestedDueDateDays": 1,
  "suggestedMessageTemplate": "Olá [Nome], conforme combinado em nossa ligação...",
  "keyRiskDetected": "Cliente mencionou estar avaliando proposta mais barata do concorrente",
  "summaryBulletPoints": [
    "Cliente demonstrou interesse no módulo de telemetria",
    "Pediu revisão na taxa de instalação"
  ]
}`;

    try {
      const response = await model.invoke([
        new SystemMessage(systemPrompt),
        new HumanMessage(`Anotações da Interação:\n${JSON.stringify(note, null, 2)}`),
      ]);

      await logAiUsage({
        model: response.response_metadata.model,
        usage: response.response_metadata.tokenUsage,
        latencyMs: Date.now() - startTime,
        promptId: 'next-best-action',
      });

      return cleanGeneratedAction(cleanAndParseJson<unknown>(response.content), note.rawNote);
    } catch (error: any) {
      logger.error({ err: error }, 'Erro ao calcular Next Best Action');
      return fallbackResult(note.rawNote);
    }
  }
}
