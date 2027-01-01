import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { cleanAndParseJson, getAiModel, logAiUsage } from '../../../lib/ai/gateway.js';
import { logger } from '../../../lib/logger.js';

export interface PlaybookChapterInput {
  topic: string; // ex: 'Como Contornar a Objeção "Já tenho Seguro e não preciso de Rastreamento"'
  targetAudience: 'SDR' | 'Closer' | 'Onboarding' | 'CS';
  industrySegment: string; // ex: 'Transportadoras de Cargas Perigosas e Químicos'
  winningPatternsObserved?: string[];
}

export interface GeneratedPlaybookChapter {
  title: string;
  targetPersona: string;
  diagnosticQuestionsSpin: {
    situation: string[];
    problem: string[];
    implication: string[];
    needPayoff: string[];
  };
  objectionTurnaroundScripts: Array<{
    customerSays: string;
    recommendedReply: string;
    psychologicalRationale: string;
  }>;
  goldenRules: string[];
  checklistForSuccess: string[];
}

/**
 * Cópia de PDF/planilha/página traz rótulo em largura total ou com
 * zero-width (`Ｐｒｅçｏ`, `ＳＤＲ`, `Tópico\u200B`): a entrada ia crua para
 * o prompt e para o capítulo de fallback, e a saída da IA voltava crua —
 * título incasável, item só-invisível nas listas e script quebrado passavam
 * como capítulo válido (FIX-PLAYBOOKS-37; os geradores de objeções/Playbook
 * Vivo já limpavam a saída na frente 36, este não). Rótulo casa a forma
 * limpa (NFKC dobra fullwidth/NBSP para ASCII, zero-width/BOM/hífen suave
 * removidos); texto livre preserva a grafia e perde só o invisível.
 * Só-invisível vale como ausente.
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
function cleanFreeTextList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(cleanFreeText).filter(Boolean) : [];
}

const TARGET_AUDIENCES = ['SDR', 'Closer', 'Onboarding', 'CS'] as const;
function cleanTargetAudience(value: unknown): PlaybookChapterInput['targetAudience'] | null {
  const cleaned = cleanCopyText(value).toLowerCase();
  return TARGET_AUDIENCES.find((audience) => audience.toLowerCase() === cleaned) ?? null;
}

function cleanChapterInput(input: PlaybookChapterInput): PlaybookChapterInput {
  const topic = cleanCopyText(input?.topic);
  const industrySegment = cleanCopyText(input?.industrySegment);
  const targetAudience = cleanTargetAudience(input?.targetAudience);
  if (!topic || !industrySegment || !targetAudience) {
    throw new Error(
      'Parâmetros do capítulo incompletos: tópico, público-alvo e segmento reais são obrigatórios.',
    );
  }
  const winningPatternsObserved = cleanFreeTextList(input.winningPatternsObserved);
  return {
    topic,
    targetAudience,
    industrySegment,
    ...(winningPatternsObserved.length > 0 ? { winningPatternsObserved } : {}),
  };
}

/** Capítulo da IA sem título/persona ou sem nenhum conteúdo real nas listas
 * não é capítulo: devolve `null` e o chamador cai no fallback, nunca
 * sucesso quebrado. Item/script sem campo real é descartado sem derrubar
 * os demais. */
function cleanGeneratedChapter(candidate: unknown): GeneratedPlaybookChapter | null {
  if (!candidate || typeof candidate !== 'object') return null;
  const raw = candidate as Record<string, unknown>;
  const spin =
    raw.diagnosticQuestionsSpin && typeof raw.diagnosticQuestionsSpin === 'object'
      ? (raw.diagnosticQuestionsSpin as Record<string, unknown>)
      : {};
  const chapter: GeneratedPlaybookChapter = {
    title: cleanCopyText(raw.title),
    targetPersona: cleanCopyText(raw.targetPersona),
    diagnosticQuestionsSpin: {
      situation: cleanFreeTextList(spin.situation),
      problem: cleanFreeTextList(spin.problem),
      implication: cleanFreeTextList(spin.implication),
      needPayoff: cleanFreeTextList(spin.needPayoff),
    },
    objectionTurnaroundScripts: (Array.isArray(raw.objectionTurnaroundScripts)
      ? raw.objectionTurnaroundScripts
      : []
    ).flatMap((script) => {
      if (!script || typeof script !== 'object') return [];
      const fields = script as Record<string, unknown>;
      const cleaned = {
        customerSays: cleanFreeText(fields.customerSays),
        recommendedReply: cleanFreeText(fields.recommendedReply),
        psychologicalRationale: cleanFreeText(fields.psychologicalRationale),
      };
      return Object.values(cleaned).every(Boolean) ? [cleaned] : [];
    }),
    goldenRules: cleanFreeTextList(raw.goldenRules),
    checklistForSuccess: cleanFreeTextList(raw.checklistForSuccess),
  };
  const spinCount = Object.values(chapter.diagnosticQuestionsSpin).reduce(
    (total, questions) => total + questions.length,
    0,
  );
  const hasContent =
    spinCount > 0 &&
    chapter.objectionTurnaroundScripts.length > 0 &&
    chapter.goldenRules.length > 0 &&
    chapter.checklistForSuccess.length > 0;
  return chapter.title && chapter.targetPersona && hasContent ? chapter : null;
}

function fallbackChapter(input: PlaybookChapterInput): GeneratedPlaybookChapter {
  return {
    title: input.topic,
    targetPersona: input.industrySegment,
    diagnosticQuestionsSpin: {
      situation: ['Quantos veículos compõem a frota?'],
      problem: ['Quais as maiores dificuldades na gestão diária?'],
      implication: ['Qual o impacto no faturamento?'],
      needPayoff: ['Como a automação melhoraria o resultado?'],
    },
    objectionTurnaroundScripts: [
      {
        customerSays: 'Preciso pensar.',
        recommendedReply: 'Com certeza. Qual ponto principal você gostaria de analisar?',
        psychologicalRationale: 'Isola a objeção oculta.',
      },
    ],
    goldenRules: ['Sempre faça perguntas abertas.'],
    checklistForSuccess: ['Revisar histórico antes do contato.'],
  };
}

export class PlaybookAiService {
  async generatePlaybookChapter(rawInput: PlaybookChapterInput): Promise<GeneratedPlaybookChapter> {
    // Entrada só-invisível/fora do domínio é erro visível antes de gastar
    // chamada de IA — nunca capítulo de fallback com título invisível.
    const input = cleanChapterInput(rawInput);
    const model = getAiModel('local-llama3-fast', 0.2, 'playbook-ai');
    const startTime = Date.now();

    const systemPrompt = `Você é o Head de Capacitação Comercial e autor do Playbook de Vendas da Birth Hub 360 / Birth Hub 360.
Escreva um capítulo completo e prático do Playbook de Vendas sobre o tema solicitado.
Estruture utilizando a metodologia SPIN Selling adaptada para o mercado de logística, telemetria e gestão de risco.

Retorne SEMPRE e APENAS um JSON válido no formato:
{
  "title": "Título Claro do Capítulo",
  "targetPersona": "Perfil do cliente alvo",
  "diagnosticQuestionsSpin": {
    "situation": ["Qual o tamanho atual da sua frota?", "Quantas viagens por mês passam por rotas de alto risco?"],
    "problem": ["Com que frequência você tem problemas de quebra mecânica não prevista?", "Já enfrentou roubo de carga no último ano?"],
    "implication": ["Quanto custa para sua operação 1 dia de caminhão parado esperando resgate?", "Como o sinistro impacta o valor da sua apólice de seguro?"],
    "needPayoff": ["Se você pudesse travar remotamente o baú em caso de desvio sem depender do motorista, quanto isso aumentaria a segurança dos embarcadores?"]
  },
  "objectionTurnaroundScripts": [
    {
      "customerSays": "Já tenho seguro, não preciso de telemetria avançada.",
      "recommendedReply": "Entendo perfeitamente, o seguro é essencial. Mas o seguro paga a carga depois do roubo, enquanto a telemetria impede o roubo e evita que você perca o contrato com o seu cliente embarcador.",
      "psychologicalRationale": "Mostra que a perda do contrato com o cliente final é pior que a indenização da seguradora."
    }
  ],
  "goldenRules": ["Nunca discuta com a objeção do cliente; valide primeiro e redirecione."],
  "checklistForSuccess": ["Validar decisor", "Calcular custo da dor antes de passar preço"]
}`;

    try {
      const response = await model.invoke([
        new SystemMessage(systemPrompt),
        new HumanMessage(`Parâmetros do Playbook:\n${JSON.stringify(input, null, 2)}`),
      ]);

      await logAiUsage({
        model: response.response_metadata.model,
        usage: response.response_metadata.tokenUsage,
        latencyMs: Date.now() - startTime,
        promptId: 'playbook-generation',
      });

      const chapter = cleanGeneratedChapter(
        cleanAndParseJson<GeneratedPlaybookChapter>(response.content),
      );
      if (!chapter) {
        logger.warn(
          { topic: input.topic },
          'Capítulo do playbook sem conteúdo real na saída da IA, usando fallback.',
        );
        return fallbackChapter(input);
      }
      return chapter;
    } catch (error: any) {
      logger.error({ err: error }, 'Erro ao gerar capítulo do playbook');
      return fallbackChapter(input);
    }
  }
}
