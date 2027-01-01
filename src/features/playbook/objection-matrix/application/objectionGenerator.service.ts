import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { cleanAndParseJson, getAiModel, logAiUsage } from '../../../../lib/ai/gateway.js';
import { logger } from '../../../../lib/logger.js';
import { prisma } from '../../../../lib/prisma.js';

/** Abaixo disso, um segmento vira sugestão a partir de um único caso anedótico — não um padrão
 * real observado. Mesmo espírito de `lossTaxonomy.ts`: nunca transformar um dado isolado em algo
 * que pareça uma conclusão estatística. */
const MIN_REAL_DEALS_PER_GROUP = 2;
/** Teto de chamadas de IA por rodada — controla custo/latência, não qualidade do dado de entrada
 * (os grupos descartados continuam reais, só ficam de fora desta rodada). */
const MAX_GROUPS_PER_RUN = 6;
const MAX_LOST_LEADS_SCANNED = 300;

export interface ObjectionSuggestion {
  segment: string;
  persona: string;
  objectionTitle: string;
  objectionText: string;
  responseScript: string;
  keyDifferentiator: string;
  /** Quantos negócios perdidos reais sustentam esta sugestão — nunca inventado, vem da própria
   * consulta ao banco, não do texto que a IA devolveu. */
  evidenceCount: number;
  /** Motivos de perda originais (texto livre do CRM) que embasaram a sugestão — proveniência para
   * quem for revisar antes de adicionar à matriz. */
  sourceLossReasons: string[];
}

export interface GenerateObjectionSuggestionsResult {
  suggestions: ObjectionSuggestion[];
  /** Presente só quando `suggestions` está vazio — por quê (nunca um array vazio silencioso). */
  emptyReason?: string;
}

interface LostDealGroup {
  segment: string;
  persona: string;
  lossReasons: string[];
}

interface GeneratedObjectionCandidate {
  objectionTitle: string;
  objectionText: string;
  responseScript: string;
  keyDifferentiator: string;
}

/**
 * Cópia de PDF/planilha/página traz tenant/segmento/persona em largura total
 * ou com zero-width (`ｏｒｇ-１`, `Ｓａúｄｅ\u200B`): só o `trim()` não casava
 * o registro limpo — consulta em tenant fantasma e grupo fragmentado abaixo
 * do mínimo de 2, nenhuma sugestão em silêncio. NFKC dobra fullwidth/NBSP
 * para ASCII e zero-width/BOM/hífen suave são removidos; acento/caixa são
 * preservados no rótulo. Só-invisível vale como ausente.
 */
const INVISIBLE_COPY_CHARS = /[\u200B-\u200D\uFEFF\u00AD]/g;
function cleanCopyText(value: unknown): string {
  return typeof value === 'string'
    ? value.normalize('NFKC').replace(INVISIBLE_COPY_CHARS, '').trim()
    : '';
}

/**
 * Saída da IA também é texto não confiável: título fullwidth/invisível
 * gravava incasável na Matriz ao aprovar a sugestão e campo só-invisível/
 * ausente virava sugestão quebrada, aprovável só para falhar na criação
 * (FIX-PLAYBOOKS-36). Título é rótulo e casa a forma limpa; texto livre
 * preserva a grafia (fullwidth incluso) e perde só o invisível. Candidato
 * sem algum campo obrigatório real é descartado — o pareamento com os
 * grupos não se perde, então os demais grupos seguem.
 */
function cleanGeneratedFreeText(value: unknown): string {
  return typeof value === 'string' ? value.replace(INVISIBLE_COPY_CHARS, '').trim() : '';
}

function cleanGeneratedCandidate(candidate: unknown): GeneratedObjectionCandidate | null {
  if (!candidate || typeof candidate !== 'object') return null;
  const raw = candidate as Record<string, unknown>;
  const cleaned = {
    objectionTitle: cleanCopyText(raw.objectionTitle),
    objectionText: cleanGeneratedFreeText(raw.objectionText),
    responseScript: cleanGeneratedFreeText(raw.responseScript),
    keyDifferentiator: cleanGeneratedFreeText(raw.keyDifferentiator),
  };
  return Object.values(cleaned).every(Boolean) ? cleaned : null;
}

/**
 * Chave de agrupamento segmento/persona: texto livre do CRM chega com caixa,
 * acento e espaçamento variados ("Saúde"/"saude", "Diretor  Comercial").
 * Sem normalizar, o mesmo grupo real fragmentava em grupos de 1 caso e caía
 * no mínimo de 2 — nenhuma sugestão, em silêncio. O rótulo exibido preserva
 * a primeira grafia limpa vista; só a chave ignora caixa/acento.
 */
function groupKeyPart(value: string): string {
  return cleanCopyText(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

async function loadLostDealGroups(organizationId: string): Promise<LostDealGroup[]> {
  const leads = await prisma.lead.findMany({
    where: { organizationId, status: 'Negocios_Perdidos', lossReason: { not: null } },
    orderBy: { closedAt: 'desc' },
    take: MAX_LOST_LEADS_SCANNED,
    select: {
      lossReason: true,
      company: { select: { segment: true } },
      contact: { select: { role: true } },
    },
  });

  const groups = new Map<string, LostDealGroup>();
  for (const lead of leads) {
    // Motivo só-invisível não é evidência real; o válido preserva a grafia
    // original (proveniência), só aparado nas bordas.
    const reason = cleanCopyText(lead.lossReason) ? lead.lossReason?.trim() : '';
    if (!reason) continue;
    const segment = cleanCopyText(lead.company?.segment) || 'Segmento não informado';
    const persona = cleanCopyText(lead.contact?.role) || 'Decisor não informado';
    const key = `${groupKeyPart(segment)}::${groupKeyPart(persona)}`;
    const group = groups.get(key);
    if (group) {
      group.lossReasons.push(reason);
    } else {
      groups.set(key, { segment, persona, lossReasons: [reason] });
    }
  }

  return Array.from(groups.values())
    .filter((group) => group.lossReasons.length >= MIN_REAL_DEALS_PER_GROUP)
    .sort((a, b) => b.lossReasons.length - a.lossReasons.length)
    .slice(0, MAX_GROUPS_PER_RUN);
}

function buildPrompt(groups: LostDealGroup[]): { system: string; human: string } {
  const system = `Você é um especialista em capacitação comercial B2B. Para CADA grupo de negócios perdidos abaixo (segmento + persona do decisor + motivos de perda REAIS registrados no CRM), produza UMA entrada de matriz de objeções que reflita o padrão real observado.

REGRAS RÍGIDAS:
1. A objeção ("objectionText") precisa refletir o(s) motivo(s) de perda REAIS fornecidos para aquele grupo — nunca invente uma objeção genérica de mercado que não tenha base nos motivos listados.
2. Se os motivos fornecidos forem vagos, produza a melhor síntese possível deles — nunca substitua por um motivo diferente do que foi dado.
3. "responseScript" é uma resposta concreta e específica ao padrão observado, não um conselho genérico de vendas.
4. "keyDifferentiator" é o argumento/diferencial que endereça a causa raiz da perda, não uma frase motivacional vazia.
5. Responda em português do Brasil, tom direto e prático.

Retorne SEMPRE e APENAS um array JSON, na MESMA ORDEM dos grupos recebidos, um item por grupo:
[
  {
    "objectionTitle": "Título curto da objeção",
    "objectionText": "Como o prospect verbaliza essa objeção, refletindo os motivos reais fornecidos",
    "responseScript": "Script de resposta concreto",
    "keyDifferentiator": "Diferencial que endereça a causa raiz"
  }
]`;

  const human = `Grupos de negócios perdidos reais (${groups.length}):\n${JSON.stringify(
    groups.map((group, index) => ({
      grupo: index + 1,
      segmento: group.segment,
      persona: group.persona,
      motivosDePerdaReais: group.lossReasons,
    })),
    null,
    2,
  )}`;

  return { system, human };
}

/**
 * Gera sugestões de itens de matriz de objeções a partir de negócios REALMENTE perdidos (item 7
 * de "IA Agêntica de Vendas") — nunca script genérico de mercado. Retorna sugestões para revisão
 * humana; NÃO persiste em `ObjectionMatrixItem` (isso continua exigindo o fluxo de criação
 * existente, `POST /api/playbook/objection-matrix`, com o mesmo controle de acesso de sempre).
 */
export async function generateObjectionSuggestions(
  rawOrganizationId: string,
): Promise<GenerateObjectionSuggestionsResult> {
  const organizationId = cleanCopyText(rawOrganizationId);
  // Tenant só-invisível consultava organização fantasma (o Playbook Vivo já
  // retornava cedo na frente 33; aqui a consulta ia com ''/variante).
  if (!organizationId) {
    return {
      suggestions: [],
      emptyReason: 'Organização não informada para gerar sugestões.',
    };
  }
  const groups = await loadLostDealGroups(organizationId);
  if (groups.length === 0) {
    return {
      suggestions: [],
      emptyReason:
        'Nenhum grupo de negócios perdidos com motivo registrado tem casos reais suficientes (mínimo 2 por segmento/persona) para gerar uma sugestão ainda.',
    };
  }

  const { system, human } = buildPrompt(groups);
  const model = getAiModel('local-llama3-fast', 0.3, 'objection-generator');
  const startTime = Date.now();

  try {
    const response = await model.invoke([new SystemMessage(system), new HumanMessage(human)]);
    await logAiUsage({
      model: response.response_metadata.model,
      usage: response.response_metadata.tokenUsage,
      latencyMs: Date.now() - startTime,
      promptId: 'objection-generator',
    });

    const candidates = cleanAndParseJson<GeneratedObjectionCandidate[]>(response.content);
    if (!Array.isArray(candidates) || candidates.length !== groups.length) {
      logger.warn(
        { organizationId, groupsCount: groups.length, candidatesCount: candidates?.length },
        'Negociador de objeções: IA devolveu formato inesperado, descartando a rodada em vez de casar dados errados.',
      );
      return {
        suggestions: [],
        emptyReason: 'A IA devolveu um formato inesperado nesta tentativa — tente gerar novamente.',
      };
    }

    const suggestions = groups.flatMap((group, index) => {
      const candidate = cleanGeneratedCandidate(candidates[index]);
      if (!candidate) return [];
      return [
        {
          segment: group.segment,
          persona: group.persona,
          ...candidate,
          evidenceCount: group.lossReasons.length,
          sourceLossReasons: group.lossReasons,
        },
      ];
    });
    if (suggestions.length === 0) {
      logger.warn(
        { organizationId, groupsCount: groups.length },
        'Negociador de objeções: IA devolveu candidatos sem campo obrigatório real, descartando a rodada.',
      );
      return {
        suggestions: [],
        emptyReason: 'A IA devolveu um formato inesperado nesta tentativa — tente gerar novamente.',
      };
    }
    return { suggestions };
  } catch (error: any) {
    logger.error(
      { err: error, organizationId },
      'Falha ao gerar sugestões de objeções a partir de negócios perdidos.',
    );
    return {
      suggestions: [],
      emptyReason: 'Falha ao gerar sugestões via IA nesta tentativa — tente novamente.',
    };
  }
}
