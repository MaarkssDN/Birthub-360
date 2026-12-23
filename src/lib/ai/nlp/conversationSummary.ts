// Resumo extrativo determinístico + sentimento agregado pt-BR.
// Sem chamada de modelo, sem custo, sem dado real: pensado para rodar sobre
// texto já sanitizado (Teca/Gaia) e, como defesa extra, redige e-mail,
// CPF formatado (000.000.000-00) e telefone BR antes de ecoar qualquer trecho
// no resumo. CPF sem pontuação, nome e endereço não são desta função: a
// entrada tem de chegar sanitizada por Teca/Gaia.
// Sem chamada de modelo, sem custo: pensado para rodar sobre texto já
// sanitizado e, como defesa extra, redige PII (e-mail, CPF/CNPJ
// formatados ou não, cartão, CEP, endereço, telefone BR) e aplica teto
// antes de ecoar qualquer trecho no resumo.
//
// Estado do pipeline (confronto H70, 18/12/2026): `analyzeConversationPtBr`
// e o léxico de `sentiment.ts` NÃO têm chamador de produção — só testes.
// Os pipelines vivos de resumo/sentimento são os de LLM: WhatsApp
// (`conversation-intelligence.service.ts` via `whatsappSignal.worker.ts`),
// copiloto (`meeting-synthesis.service.ts`) e e-mail
// (`emailIntentClassifier.ts`); deste módulo eles consomem apenas
// `redactBasicPii`/`capRedactedText`. Ligar a análise determinística
// (ex.: fallback sem custo quando o LLM falha) exige decisão de
// produto/dono do canal e destino de persistência — não presumir conexão.
import { detectPiiBr } from '../guardrails/pii-recognizers-br.js';
import { analyzeCalibratedPtBrSentiment } from './sentiment.js';

export type ConversationRole = 'cliente' | 'atendente' | 'sistema';
export type ConversationSentiment = 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE';

export interface ConversationMessage {
  role: ConversationRole;
  text: string;
  at?: string;
}

export interface ConversationAnalysis {
  summary: string;
  sentiment: ConversationSentiment;
  /** Score ponderado: mensagem do cliente pesa 2, do atendente pesa 1. */
  score: number;
  messageCount: number;
  counts: Record<ConversationSentiment, number>;
  /** Fração de mensagens analisáveis com algum marcador de sentimento (0–1). */
  sentimentCoverage: number;
  /**
   * Tendência do sentimento do cliente: compara a média de score da
   * primeira metade das mensagens do cliente com a segunda metade.
   * SEM_DADOS quando há menos de 2 mensagens do cliente.
   */
  sentimentTrend: 'MELHORANDO' | 'PIORANDO' | 'ESTAVEL' | 'SEM_DADOS';
  /** Tópicos comerciais detectados, por nº de mensagens que os citam. */
  topics: { topic: string; messageCount: number }[];
  /**
   * Urgência de atendimento derivada dos sinais já calculados:
   * ALTA com risco de churn ou piora com score negativo; MEDIA com
   * qualquer risco ou score negativo; BAIXA nos demais casos.
   */
  urgency: 'ALTA' | 'MEDIA' | 'BAIXA';
  /**
   * Perguntas do cliente sem resposta posterior do atendente
   * (mensagens do cliente com "?" depois da última fala do atendente),
   * com PII básica redigida.
   */
  openQuestions: string[];
  /** Próximo passo sugerido, derivado de urgência/perguntas/ações. */
  suggestedNextStep: string;
  highlights: string[];
  actionItems: string[];
  matchedColloquialisms: string[];
  risks: string[];
}

export interface ConversationAnalysisOptions {
  maxHighlights?: number;
}

const RISK_TAGS = new Set(['risco_churn', 'sarcasmo_ou_ironia', 'insatisfacao_direta']);

const TOPIC_WEIGHTS: readonly [RegExp, number][] = [
  [/\b(?:proposta|contrato|preço|preco|valor|desconto|prazo)\b/i, 3],
  [/\b(?:problema|erro|falha|cancelar|cancelamento|reclamação|reclamacao)\b/i, 3],
  [/\b(?:agendar|reunião|reuniao|retornar|ligar|enviar|mandar|aprovar|assinar)\b/i, 2],
  [/\b(?:aprovado|fechado|resolvido|confirmado)\b/i, 2],
];

const TOPIC_PATTERNS: readonly [string, RegExp][] = [
  ['preco', /\b(?:preço|preco|valor|desconto|mensalidade)\b/i],
  ['prazo', /\b(?:prazo|entrega|implantação|implantacao)\b/i],
  ['contrato', /\b(?:contrato|assinatura|assinar|renovação|renovacao)\b/i],
  ['proposta', /\b(?:proposta|orçamento|orcamento|cotação|cotacao)\b/i],
  ['suporte', /\b(?:problema|erro|falha|suporte|chamado)\b/i],
  ['agendamento', /\b(?:agendar|reunião|reuniao|remarcar|horário|horario)\b/i],
  ['cancelamento', /\b(?:cancelar|cancelamento|encerrar|rescindir)\b/i],
];

const ACTION_PATTERNS: readonly RegExp[] = [
  /\b(?:enviar|mandar|encaminhar)\b/i,
  /\b(?:agendar|marcar|remarcar)\b/i,
  /\b(?:retornar|ligar|chamar)\b/i,
  /\b(?:aprovar|assinar|confirmar)\b/i,
];

const ADDRESS_COMPLEMENT =
  '(?:apto\\.?|apartamento|bloco|casa|sala|andar|loja|galpão|quadra|lote|km|torre|conj\\.?|conjunto)';
const ADDRESS_COMPLEMENT_PHRASE =
  `(?:${ADDRESS_COMPLEMENT}\\s+[a-z0-9-]+|\\d{1,3}[ºo]\\s+andar|` +
  '(?:fundos|frente)(?:\\s+d[aeo]\\s+casa)?)';
const ADDRESS_COMPONENT = new RegExp(
  `^(?:(?:${ADDRESS_COMPLEMENT_PHRASE}\\s*)+` +
    '|(?:n[ºo.]?\\s*)?\\d{1,6}[a-z]?\\b' +
    `(?:\\s+${ADDRESS_COMPLEMENT_PHRASE})*` +
    '|cep\\s*:?\\s*\\d{5}-?\\d{3}\\b|\\d{5}-\\d{3}\\b|s/n\\b|sem\\s+número\\b' +
    '|centro\\b|zona\\s+[\\p{L}]+)',
  'iu',
);
const ADDRESS_TAIL = new RegExp(
  `\\b(?:(?:${ADDRESS_COMPLEMENT_PHRASE}\\s*)+` +
    '|cep\\s*:?\\s*\\d{5}-?\\d{3}|\\d{5}-\\d{3}|s/n|sem\\s+número)\\b',
  'giu',
);
const ADDRESS_PLACE_PREFIXES = new Set([
  'bairro',
  'condomínio',
  'condominio',
  'edifício',
  'edificio',
  'prédio',
  'predio',
  'residencial',
]);
const ADDRESS_PARTICLES = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
// Segmento de cláusula/sentimento depois do endereço não é bairro/cidade,
// mesmo capitalizado ("Cliente Insatisfeito", "Urgência Alta", "Amanhã").
// Sem esta trava, o span guloso comia o sinal que WhatsApp/e-mail resumem.
const ADDRESS_CLAUSE_TOKENS = new Set([
  'cliente',
  'pode',
  'pediu',
  'pede',
  'aprovou',
  'aprova',
  'cancelou',
  'cancela',
  'quer',
  'precisa',
  'entrega',
  'entregar',
  'entregue',
  'retirar',
  'retire',
  'retorno',
  'urgente',
  'urgência',
  'urgencia',
  'amanhã',
  'amanha',
  'hoje',
  'ontem',
  'agora',
  'reunião',
  'reuniao',
  'proposta',
  'contrato',
  'insatisfeito',
  'insatisfeita',
  'insatisfação',
  'insatisfacao',
  'reclamação',
  'reclamacao',
  'problema',
  'erro',
  'falha',
  'atendimento',
  'suporte',
  'desconto',
  'prazo',
  'valor',
  'preço',
  'preco',
  'cancelamento',
  'teremos',
  'está',
  'esta',
  'foi',
  'será',
  'sera',
  'fica',
  'mora',
  'trabalha',
  'muito',
  'próximo',
  'proximo',
  'portão',
  'portao',
  'referência',
  'referencia',
  'perto',
  'qualidade',
  'péssima',
  'pessima',
  'péssimo',
  'pessimo',
  'ruim',
  'ótimo',
  'otimo',
]);
// Cabeça de segmento comercial não é lugar, mesmo sem verbo
// ("produto errado", "fatura vencida"); só a cabeça, para não barrar
// lugar legítimo com a palavra no meio.
const ADDRESS_NON_PLACE_HEADS = new Set([
  'produto',
  'serviço',
  'servico',
  'equipe',
  'fatura',
  'boleto',
  'pagamento',
  'cobrança',
  'cobranca',
  'agendamento',
  'horário',
  'horario',
  'assinatura',
  'mensalidade',
  'técnico',
  'tecnico',
  'instalação',
  'instalacao',
]);
const BRAZIL_UFS = new Set([
  'AC',
  'AL',
  'AP',
  'AM',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MT',
  'MS',
  'MG',
  'PA',
  'PB',
  'PR',
  'PE',
  'PI',
  'RJ',
  'RN',
  'RS',
  'RO',
  'RR',
  'SC',
  'SP',
  'SE',
  'TO',
]);

interface AddressToken {
  text: string;
  lower: string;
  start: number;
  end: number;
}

function addressTokens(text: string): AddressToken[] {
  return [...text.matchAll(/[\p{L}][\p{L}'-]*|\d{1,6}[a-zº]?/giu)].map((match) => ({
    text: match[0],
    lower: match[0].toLowerCase(),
    start: match.index,
    end: match.index + match[0].length,
  }));
}

/** Conta tokens de lugar (bairro/cidade) até cláusula, número ou teto. */
function consumePlaceTokens(
  tokens: readonly AddressToken[],
  startIndex: number,
  maxTokens: number,
): number {
  let count = 0;
  for (let index = startIndex; index < tokens.length && count < maxTokens; index += 1) {
    const token = tokens[index];
    if (/^\d/.test(token.text) || ADDRESS_CLAUSE_TOKENS.has(token.lower)) break;
    if (ADDRESS_PARTICLES.has(token.lower)) {
      const next = tokens[index + 1];
      if (count === 0 || !next || /^\d/.test(next.text) || ADDRESS_CLAUSE_TOKENS.has(next.lower)) {
        break;
      }
    }
    count += 1;
  }
  while (count > 0 && ADDRESS_PARTICLES.has(tokens[startIndex + count - 1].lower)) {
    count -= 1;
  }
  return count;
}

// Referência de endereço identificável ("portão azul", "próximo ao metrô
// Sé", "em frente à padaria do Zé") localiza a moradia tanto quanto o
// logradouro. Só com marco/casa/cor e contexto de endereço — uso genérico
// ("próximo passo", "portão de embarque", "referência do produto",
// "em frente à tela") é preservado. Precisão fina segue MOD-04 Gaia.
const REFERENCE_LANDMARK =
  '(?:metrô|metro|estação|estacao|padaria|mercado|supermercado|farmácia|farmacia|escola|hospital|shopping|praça|praca|igreja|banco|posto|esquina|ponte|parque|universidade|faculdade|terminal|aeroporto|rodoviária|rodoviaria|cemitério|cemiterio|clube|academia|hotel|delegacia|prefeitura|fórum|forum|cartório|cartorio|pizzaria|restaurante|lanchonete|bar|loja|oficina|borracharia|papelaria|livraria|creche|biblioteca|museu|teatro|cinema|estádio|estadio|ginásio|ginasio|quadra|campo|feira|açougue|acougue|sorveteria|floricultura|clínica|clinica|correios|lotérica|loterica|salão|salao|barbearia|ponto\\s+de\\s+ônibus|ponto\\s+de\\s+onibus|parada\\s+de\\s+ônibus|parada\\s+de\\s+onibus|rotatória|rotatoria|viaduto|passarela|semáforo|semaforo|sinal|antena|galpão|galpao|fábrica|fabrica|sítio|sitio|chácara|chacara|fazenda|condomínio|condominio|prédio|predio|edifício|edificio|residencial|comunidade|beco|viela|escadaria|ladeira|morro|rio|lago|mata|terreno|casa)';
// Nome do marco capitalizado ou minúsculo ("metrô sé", "padaria do zé"):
// a frase já está em contexto de endereço, então o token seguinte só é
// preservado se for cláusula (verbo/advérbio/sentimento), não nome.
const REFERENCE_CLAUSE =
  '(?:amanhã|amanha|hoje|ontem|agora|cliente|pode|pediu|pede|urgente|urgência|urgencia|insatisfeito|insatisfeita|estou|está|esta|trabalho|trabalha|moro|mora|fica|foi|será|sera|quer|precisa|entrega|entregar|retorno|reunião|reuniao|proposta|contrato|problema|erro|falha|muito|bem|mal|também|tambem|já|ja|ainda|então|entao|porque|quando|onde|aqui|ali|lá|la|isso|você|voce|ele|ela|eu|mas|que|com|para|pra|por|sem)';
const REFERENCE_NAME_TOKEN = `(?!${REFERENCE_CLAUSE}(?![\\p{L}]))[\\p{L}][\\p{L}'-]{1,}`;
const REFERENCE_NAME = `(?:\\s+(?:de|da|do|das|dos|e)\\s+${REFERENCE_NAME_TOKEN}|\\s+${REFERENCE_NAME_TOKEN}){0,3}`;
const REFERENCE_PHRASE = new RegExp(
  '^(?:' +
    '(?:próximo|proximo|perto|em\\s+frente|ao\\s+lado|atrás|atras|defronte)\\s+(?:ao|à|a|do|da|de)\\s+' +
    REFERENCE_LANDMARK +
    '(?![\\p{L}])' +
    REFERENCE_NAME +
    '|portão\\s+(?:azul|verde|vermelho|preto|branco|amarelo|cinza|marrom|laranja|rosa|de\\s+ferro|de\\s+madeira|automático|automatico|eletrônico|eletronico)' +
    '|(?:casa|muro|fachada)\\s+(?:azul|verde|vermelha?|preta?|branca?|amarela?|cinza|marrom|laranja|rosa)' +
    '|casa\\s+d[oe]\\s+portão\\s+(?:azul|verde|vermelho|preto|branco|amarelo|cinza|marrom|laranja|rosa)' +
    ')',
  'iu',
);

function matchReferencePhrase(text: string): number {
  const match = text.match(REFERENCE_PHRASE);
  return match ? match[0].length : 0;
}

/**
 * Comprimento consumido de um segmento pós-vírgula do endereço, ou 0 se o
 * segmento é cláusula. Bairro/cidade minúsculos e condomínio/edifício
 * entram; segmento de sentimento/ação sai preservado.
 */
function matchAddressSegment(segment: string): number {
  const tokens = addressTokens(segment);
  if (tokens.length === 0) return 0;
  const first = tokens[0];

  const reference = matchReferencePhrase(segment);
  if (reference > 0) return reference;
  if (ADDRESS_PLACE_PREFIXES.has(first.lower)) {
    const placeCount = consumePlaceTokens(tokens, 1, 5);
    return placeCount > 0 ? tokens[placeCount].end : 0;
  }
  if (first.lower === 'e') {
    const placeCount = consumePlaceTokens(tokens, 1, 6);
    return placeCount > 0 ? tokens[placeCount].end : 0;
  }
  if (/^[A-Z]{2}$/.test(first.text) && BRAZIL_UFS.has(first.text)) {
    return first.end;
  }
  const component = segment.match(ADDRESS_COMPONENT);
  if (component) return component[0].trimEnd().length;
  if (ADDRESS_NON_PLACE_HEADS.has(first.lower)) return 0;

  const placeCount = consumePlaceTokens(tokens, 0, 6);
  return placeCount > 0 ? tokens[placeCount - 1].end : 0;
}

/** Consome bairro/cidade/UF/complemento após número, sem vírgula. */
function consumeAddressTail(tail: string): number {
  const trimmedTail = tail.trimStart();
  const reference = matchReferencePhrase(trimmedTail);
  if (reference > 0) return tail.length - trimmedTail.length + reference;
  const tokens = addressTokens(tail);
  if (tokens.length === 0) return 0;
  const first = tokens[0];

  if (ADDRESS_PLACE_PREFIXES.has(first.lower) || first.lower === 'e') {
    const placeCount = consumePlaceTokens(tokens, 1, 6);
    return placeCount > 0 ? tokens[placeCount].end : 0;
  }
  if (/^[A-Z]{2}$/.test(first.text) && BRAZIL_UFS.has(first.text)) {
    return first.end;
  }
  const trimmed = tail.trimStart();
  const component = trimmed.match(ADDRESS_COMPONENT);
  if (component && /^(?:cep|s\/n|sem|centro|zona|\d{5}-)/iu.test(trimmed)) {
    return tail.length - trimmed.length + component[0].trimEnd().length;
  }
  if (ADDRESS_NON_PLACE_HEADS.has(first.lower)) return 0;
  const placeCount = consumePlaceTokens(tokens, 0, 6);
  return placeCount > 0 ? tokens[placeCount - 1].end : 0;
}

function trimAddressWithoutBoundary(raw: string): number {
  const tokens = addressTokens(raw);
  if (tokens.length === 0) return raw.length;

  // "Rua 15 de Novembro cliente pediu": o número é nome do logradouro,
  // não número do endereço — a varredura de nome abaixo preserva a cláusula.
  const streetNumberName =
    tokens[1] !== undefined &&
    /^\d/.test(tokens[1].text) &&
    tokens[2] !== undefined &&
    ADDRESS_PARTICLES.has(tokens[2].lower);
  if (!streetNumberName) {
    let anchorEnd = -1;
    for (const match of raw.matchAll(ADDRESS_TAIL)) {
      anchorEnd = Math.max(anchorEnd, match.index + match[0].trimEnd().length);
    }
    for (const match of raw.matchAll(/\b\d{1,6}[a-z]?\b/gi)) {
      anchorEnd = Math.max(anchorEnd, match.index + match[0].length);
    }
    if (anchorEnd > 0) {
      return anchorEnd + consumeAddressTail(raw.slice(anchorEnd));
    }
  }

  // Logradouro sem número: consome o nome até o token de cláusula
  // ("Avenida Paulista teremos reunião" preserva a reunião).
  let lastEnd = tokens[0].end;
  let consumed = 0;
  for (let index = 1; index < tokens.length && consumed < 10; index += 1) {
    const token = tokens[index];
    if (ADDRESS_CLAUSE_TOKENS.has(token.lower)) break;
    if (ADDRESS_PARTICLES.has(token.lower)) {
      const next = tokens[index + 1];
      if (!next || ADDRESS_CLAUSE_TOKENS.has(next.lower)) break;
    }
    lastEnd = token.end;
    consumed += 1;
  }
  return consumed > 0 ? lastEnd : raw.length;
}

/**
 * O recognizer compartilhado devolve ADDRESS até o ponto final (span
 * guloso) e trunca endereços longos. No redator vivo (WhatsApp/e-mail),
 * corta o span no fim dos componentes do endereço para preservar a
 * cláusula seguinte do resumo, sem vazar número/CEP/complemento/
 * bairro/cidade. Corrigir o span na fonte é do dono guardrails/Gaia.
 */
function trimAddressEnd(text: string, start: number, end: number): number {
  const raw = text.slice(start, end);
  const boundaryPattern = /[,;]|\s+-\s+/g;
  let boundary = boundaryPattern.exec(raw);
  let sawBoundary = false;
  while (boundary !== null) {
    sawBoundary = true;
    const segmentStart = boundary.index + boundary[0].length;
    const nextBoundary = raw.slice(segmentStart).search(/[,;]|\s+-\s+/);
    const segmentEnd = nextBoundary === -1 ? raw.length : segmentStart + nextBoundary;
    const segmentRaw = raw.slice(segmentStart, segmentEnd);
    const segment = segmentRaw.trim();
    const consumed = matchAddressSegment(segment);
    if (consumed === 0) return start + boundary.index;
    if (consumed < segment.length) {
      const leading = segmentRaw.length - segmentRaw.trimStart().length;
      return start + segmentStart + leading + consumed;
    }
    boundary = boundaryPattern.exec(raw);
  }
  if (sawBoundary) return end;
  return start + trimAddressWithoutBoundary(raw);
}

/**
 * Endereço longo: o recognizer trunca o span (~110 chars) no meio dos
 * componentes e o restante (condomínio/bairro/cidade/UF/CEP) vazava.
 * Estende só por segmentos reconhecidos de endereço, até a cláusula.
 */
function extendTruncatedAddressEnd(text: string, start: number, end: number): number {
  if (end >= text.length || end - start < 100) return end;
  let cursor = end;
  const rest = text.slice(cursor);
  const segmentEnd = rest.search(/[,;]|\s+-\s+|\.(?:\s|$)/);
  if (segmentEnd > 0) cursor += segmentEnd;
  else if (segmentEnd === -1) return text.length;

  while (cursor < text.length) {
    const boundary = text.slice(cursor).match(/^(?:[,;]\s*|\s+-\s+)/);
    if (!boundary) break;
    const segmentStart = cursor + boundary[0].length;
    const remaining = text.slice(segmentStart);
    const next = remaining.search(/[,;]|\s+-\s+|\.(?:\s|$)/);
    const currentEnd = next === -1 ? remaining.length : next;
    const segmentRaw = remaining.slice(0, currentEnd);
    const segment = segmentRaw.trim();
    const consumed = matchAddressSegment(segment);
    if (consumed === 0) break;
    const leading = segmentRaw.length - segmentRaw.trimStart().length;
    cursor = segmentStart + leading + consumed;
    if (consumed < segment.length) break;
  }
  return cursor;
}

interface RedactionSpan {
  start: number;
  end: number;
  marker: string;
}

/**
 * Um span guloso pode cobrir dois endereços na mesma sentença; cortar só
 * o primeiro vazava número/cidade do segundo. Expande cada logradouro
 * dentro do span original com o próprio corte.
 */
function expandAddressSpan(text: string, span: { start: number; end: number }): RedactionSpan[] {
  const out: RedactionSpan[] = [];
  let currentStart = span.start;
  while (currentStart < span.end) {
    let trimmed = trimAddressEnd(text, currentStart, span.end);
    if (trimmed === span.end) {
      trimmed = extendTruncatedAddressEnd(text, currentStart, span.end);
    }
    if (trimmed <= currentStart) break;
    out.push({ start: currentStart, end: trimmed, marker: '[endereço removido]' });
    if (trimmed >= span.end) break;
    const rest = text.slice(trimmed, span.end);
    const next = rest.match(/\b(?:rua|avenida|av\.|travessa|alameda|estrada|rodovia)\b/i);
    if (!next || next.index === undefined) break;
    currentStart = trimmed + next.index;
  }
  return out;
}

const NOME_LIVRE_CAP =
  '[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+(?:\\s+(?:de|da|do|das|dos|e)\\s+[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+|\\s+[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+){1,3}';
const VERBO_PESSOA =
  '(?:aprovou|aprova|pediu|pede|relatou|relata|informou|informa|confirmou|confirma|cancelou|cancela|assinou|assina|ligou|liga|retornou|retorna|respondeu|responde|enviou|envia|mandou|manda|reclamou|reclama|quer|precisa|mora|trabalha|disse|falou|perguntou|solicitou|aceitou|recusou|pagou|comprou|agendou|remarcou)';
// Capitalizado nem sempre é pessoa: produto/equipe/dia/mês/cidade com
// nome de santo não viram nome só por caixa + verbo.
const NOME_LIVRE_STOP = new Set([
  'equipe',
  'plano',
  'proposta',
  'contrato',
  'empresa',
  'suporte',
  'atendimento',
  'comercial',
  'premium',
  'técnico',
  'tecnico',
  'segunda',
  'terça',
  'terca',
  'quarta',
  'quinta',
  'sexta',
  'sábado',
  'sabado',
  'domingo',
  'feira',
  'janeiro',
  'fevereiro',
  'março',
  'marco',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
  'bom',
  'boa',
  'são',
  'sao',
  'rua',
  'avenida',
  'cliente',
  'birth',
  'hub',
]);

// Sobrenome que coincide com palavra comum da stoplist ("zuleica casa",
// "mariana clara/branco", "mariana marco"): a stoplist protege a cabeça
// do sujeito comum ("o banco aprovou", "a casa ficou"), não o sobrenome
// depois de cabeça de nome em contexto forte. Lista auditável de tokens
// plausíveis como sobrenome; token comum fora dela (cliente/comercial/
// proposta) segue bloqueando o composto.
const SOBRENOME_COINCIDE_STOP = new Set([
  'casa',
  'banco',
  'mercado',
  'carro',
  'conta',
  'tela',
  'amigo',
  'amiga',
  'senhor',
  'senhora',
  'vizinho',
  'vizinha',
  'valor',
  'preço',
  'preco',
  'portão',
  'portao',
  'mora',
  'feliz',
  'vitória',
  'vitoria',
  'clara',
  'claro',
  'rosa',
  'esperança',
  'esperanca',
  'azul',
  'verde',
  'vermelho',
  'vermelha',
  'preto',
  'preta',
  'branco',
  'branca',
  'amarelo',
  'amarela',
  'cinza',
  'marrom',
  'laranja',
  'grande',
  'pequeno',
  'pequena',
  'alto',
  'alta',
  'baixo',
  'baixa',
  'novo',
  'nova',
  'marco',
  'abril',
  'maio',
  'agosto',
  'feira',
  'domingo',
  'são',
  'sao',
  'bom',
  'boa',
]);

function tokenBloqueiaNome(token: string, index: number, stop: ReadonlySet<string>): boolean {
  return stop.has(token) && !(index > 0 && SOBRENOME_COINCIDE_STOP.has(token));
}

// Cabeça ambígua sem prenome comum antes ("casa silva, insatisfeita",
// "clara aprovou"): prenome que também é palavra comum/mês/marco só
// entra com contexto forte (sobrenome, verbo de pessoa, vocativo
// pontuado, cláusula de sentimento) — solto sem contexto segue fora,
// como na lista comum. Sem NER/custo; precisão fina é MOD-04 Gaia.
const PRENOMES_AMBIGUOS = new Set([
  'clara',
  'rosa',
  'vitória',
  'vitoria',
  'esperança',
  'esperanca',
  'marco',
]);
// Sobrenomes comuns pt-BR (lista auditável): cabeça-sobrenome
// coincidente ("casa/branco silva") só vira nome com sobrenome
// conhecido depois dela; adjetivo comum ("casa bonita") preserva.
const SOBRENOMES_COMUNS = new Set([
  'silva',
  'santos',
  'oliveira',
  'souza',
  'sousa',
  'pereira',
  'costa',
  'rodrigues',
  'almeida',
  'nascimento',
  'lima',
  'araújo',
  'araujo',
  'fernandes',
  'carvalho',
  'gomes',
  'martins',
  'rocha',
  'ribeiro',
  'alves',
  'monteiro',
  'mendes',
  'barros',
  'freitas',
  'barbosa',
  'pinto',
  'castro',
  'cardoso',
  'teixeira',
  'moreira',
  'correia',
  'santana',
  'campos',
  'farias',
  'cavalcanti',
  'dias',
  'ramos',
  'reis',
  'machado',
  'sales',
  'vieira',
  'batista',
  'moraes',
  'morais',
  'macedo',
  'peixoto',
  'queiroz',
  'bragança',
  'braganca',
  // Sobrenome com sufixo de descritor (particípio/-oso/-ente): conhecido
  // prevalece sobre a regra morfológica de descritor abaixo.
  'prado',
  'furtado',
  'delgado',
  'salgado',
  'toledo',
  'alvarado',
  'maldonado',
  'veloso',
  'barroso',
  'paiva',
  'valente',
  'vicente',
  'romano',
  'aquino',
  'marino',
  // Sobrenome real de sufixo fora da lista inicial ("carro amado",
  // "conta lustosa", "loja estrada"): sem entrada aqui, a morfologia
  // de descritor abaixo o preservava mesmo com contexto forte.
  // Descritor plausível do domínio ("carro dourado/blindado") fica
  // fora de propósito — frase comum preservada.
  'amado',
  'casado',
  'criado',
  'morgado',
  'penteado',
  'granado',
  'raposo',
  'fragoso',
  'matoso',
  'lustosa',
  'pedrosa',
  'clemente',
  'parente',
  'infante',
  'amarante',
  'cavalcante',
  'galante',
  'mercante',
  'candido',
  'cândido',
  'cupido',
  'estrada',
  'granada',
  'calcada',
  'calçada',
  'amavel',
  'amável',
]);
// Descritor comum depois de cabeça comum/ambígua não é sobrenome fora
// da lista ("banco central", "carro novo", "tela inicial", "casa
// bonita"): lista auditável; token fora dela e das stoplists
// ("quaresma", "xavier") é candidato a sobrenome e só entra com o
// mesmo contexto forte exigido do sobrenome conhecido — concordante
// puro ("carro quaresma, insatisfeito") segue preservado.
const DESCRITOR_COMUM_STOP = new Set([
  'central',
  'regional',
  'nacional',
  'estadual',
  'municipal',
  'digital',
  'online',
  'presencial',
  'mensal',
  'anual',
  'semanal',
  'diário',
  'diario',
  'aberto',
  'aberta',
  'fechado',
  'fechada',
  'pronto',
  'pronta',
  'quebrado',
  'quebrada',
  'parado',
  'parada',
  'ativo',
  'ativa',
  'inativo',
  'inativa',
  'bloqueado',
  'bloqueada',
  'liberado',
  'liberada',
  'pendente',
  'urgente',
  'importante',
  'secundário',
  'secundario',
  'especial',
  'específico',
  'especifico',
  'automático',
  'automatico',
  'manual',
  'elétrico',
  'eletrico',
  'mecânico',
  'mecanico',
  'usado',
  'usada',
  'seminovo',
  'seminova',
  'importado',
  'importada',
  'bonito',
  'bonita',
  'feio',
  'feia',
  // Descritor invariável ou de domínio fora da lista inicial ("loja
  // virtual", "banco estatal", "valor total", "conta conjunta"):
  // contexto forte não prova pessoa sobre frase comum do domínio.
  'virtual',
  'oficial',
  'popular',
  'flex',
  'compacto',
  'compacta',
  'conjunto',
  'conjunta',
  'corrente',
  'poupança',
  'poupanca',
  'salário',
  'salario',
  'estatal',
  'total',
  'bruto',
  'bruta',
  'próprio',
  'proprio',
  'própria',
  'propria',
  'residencial',
  'industrial',
  'empresarial',
  'profissional',
  'particular',
  'familiar',
  'rural',
  'local',
  'global',
  'tradicional',
  'convencional',
  'original',
  'similar',
  'superior',
  'inferior',
  'anterior',
  'posterior',
  'seguinte',
  'restante',
  'vigente',
  'permanente',
  'disponível',
  'disponivel',
  'acessível',
  'acessivel',
  'visível',
  'visivel',
  'possível',
  'possivel',
  'impossível',
  'impossivel',
  // Descritor de sufixo que coincide com prenome raro (zuleica,
  // luciano, severino, mário, gregório): lista, não morfologia.
  'físico',
  'fisico',
  'física',
  'fisica',
  'básico',
  'basico',
  'básica',
  'basica',
  'único',
  'unico',
  'única',
  'unica',
  'público',
  'publico',
  'pública',
  'publica',
  'prático',
  'pratico',
  'prática',
  'pratica',
  'urbano',
  'urbana',
  'humano',
  'humana',
  'masculino',
  'feminino',
  'bancário',
  'bancario',
  'bancária',
  'bancaria',
  'necessário',
  'necessario',
  'necessária',
  'necessaria',
  'temporário',
  'temporario',
  'temporária',
  'temporaria',
  'obrigatório',
  'obrigatorio',
  'obrigatória',
  'obrigatoria',
  'provisório',
  'provisorio',
  'provisória',
  'provisoria',
  'definitivo',
  'definitiva',
]);

// Descritor adjetival por sufixo produtivo concordando com a cabeça
// ("carro híbrido/blindado", "conta conjunta" é lista, "casa alugada",
// "tela trincada"): particípio/-oso/-ivo com a vogal de gênero da
// cabeça, ou -ável/-ível/-ante/
// -ente invariável. Sobrenome conhecido com o mesmo sufixo ("prado",
// "veloso", "valente") prevalece — ehSobrenomeCandidato consulta a
// lista de conhecidos antes. Sobrenome de sufixo ainda fora da lista
// auditável e com concordância escapa: troca declarada contra falso
// positivo em frase comum ("carro dourado/blindado"); precisão fina
// segue MOD-04 Gaia/Marcelo (NER/custo).
const DESCRITOR_SUFIXO_GENERO = /(ado|ada|ido|ida|oso|osa|ivo|iva)$/;
const DESCRITOR_SUFIXO_INVARIANT = /(ável|ível|avel|ivel|ante|ente|inte)$/;

function ehDescritorComum(token: string, generoCabeca?: 'o' | 'a' | null): boolean {
  if (DESCRITOR_COMUM_STOP.has(token)) return true;
  if (DESCRITOR_SUFIXO_INVARIANT.test(token)) return true;
  if (!DESCRITOR_SUFIXO_GENERO.test(token)) return false;
  // Sem gênero da cabeça (cabeça ambígua invariável), sufixo basta;
  // com gênero, exige concordância — sobrenome invariável fora da
  // lista ("conta prado" se não fosse conhecido) segue candidato.
  return !generoCabeca || token.endsWith(generoCabeca);
}

function ehSobrenomeCandidato(token: string, generoCabeca?: 'o' | 'a' | null): boolean {
  if (SOBRENOMES_COMUNS.has(token)) return true;
  return (
    token.length >= 3 &&
    !ehDescritorComum(token, generoCabeca) &&
    !SOBRENOME_COINCIDE_STOP.has(token) &&
    !CABECA_SOBRENOME_AMBIGUA.has(token) &&
    !PRENOMES_AMBIGUOS.has(token) &&
    !NOME_LIVRE_STOP.has(token) &&
    !SOBRENOME_STOP.has(token) &&
    !NOME_RARO_STOP.has(token)
  );
}
// Cabeça coincidente plausível como sobrenome/prenome omitido.
// Instituição/objeto (banco/mercado/carro/conta/tela/valor/preço/
// portão) fica fora desta lista: "banco silva, insatisfeito" e
// "carro silva, insatisfeito" seguem preservados quando o gênero
// concorda e não há outro contexto. Sentimento com gênero
// incompatível com a cabeça comum e sobrenome conhecido ("banco
// silva, insatisfeita", "conta silva, insatisfeito") prova pessoa
// sem NER — ver ehCabecaComumSobrenomeGeneroDivergente.
// Concordância pura segue ambígua: decisão Gaia/Marcelo.
const CABECA_SOBRENOME_AMBIGUA = new Set([
  'casa',
  'amigo',
  'amiga',
  'senhor',
  'senhora',
  'vizinho',
  'vizinha',
  'feliz',
  'clara',
  'claro',
  'rosa',
  'esperança',
  'esperanca',
  'vitória',
  'vitoria',
  'azul',
  'verde',
  'vermelho',
  'vermelha',
  'preto',
  'preta',
  'branco',
  'branca',
  'amarelo',
  'amarela',
  'cinza',
  'marrom',
  'laranja',
  'grande',
  'pequeno',
  'pequena',
  'alto',
  'alta',
  'baixo',
  'baixa',
  'novo',
  'nova',
  'marco',
  'abril',
  'maio',
  'agosto',
  'domingo',
  'boa',
]);

function ehNomeLivre(nome: string): boolean {
  return !nome
    .toLowerCase()
    .split(/\s+/)
    .some((token, index) => tokenBloqueiaNome(token, index, NOME_LIVRE_STOP));
}

// Prenomes comuns pt-BR (lista auditável, sem NER/custo): nome solto só
// entra com sobrenome válido, vocativo ou verbo — prenome que também é
// palavra comum (vitória, clara, rosa, esperança) fica fora de propósito.
const PRENOMES_COMUNS = new Set([
  'mariana',
  'maria',
  'joão',
  'joao',
  'josé',
  'jose',
  'ana',
  'carlos',
  'paulo',
  'paula',
  'fernanda',
  'fernando',
  'juliana',
  'lucas',
  'gabriel',
  'gabriela',
  'rafael',
  'rafaela',
  'bruno',
  'bruna',
  'felipe',
  'amanda',
  'aline',
  'rodrigo',
  'patrícia',
  'patricia',
  'marcelo',
  'marcela',
  'renata',
  'renato',
  'thiago',
  'tiago',
  'vanessa',
  'diego',
  'camila',
  'leonardo',
  'larissa',
  'gustavo',
  'beatriz',
  'eduardo',
  'eduarda',
  'andré',
  'andre',
  'andreia',
  'ricardo',
  'roberta',
  'roberto',
  'cláudia',
  'claudia',
  'fábio',
  'fabio',
  'fabiana',
  'daniel',
  'daniela',
  'alexandre',
  'alexandra',
  'cristina',
  'cristiano',
  'sandra',
  'marcos',
  'márcia',
  'marcia',
  'sérgio',
  'sergio',
  'mônica',
  'monica',
  'tatiana',
  'tatiane',
  'vinícius',
  'vinicius',
  'priscila',
  'wesley',
  'jonathan',
  'jéssica',
  'jessica',
  'william',
  'willian',
  'igor',
  'matheus',
  'mateus',
  'vítor',
  'vitor',
  'victor',
  'henrique',
  'caio',
  'pedro',
  'luiz',
  'luís',
  'luis',
  'antônio',
  'antonio',
  'francisco',
  'francisca',
  'raimundo',
  'sebastião',
  'sebastiao',
  'manuel',
  'joaquim',
  'geraldo',
  'rita',
  'tereza',
  'teresa',
  'vera',
  'sônia',
  'sonia',
  'regina',
  'fátima',
  'fatima',
  'aparecida',
  'conceição',
  'conceicao',
  'luzia',
  'inês',
  'ines',
  'alice',
  'laura',
  'manuela',
  'valentina',
  'sophia',
  'sofia',
  'isabella',
  'isabela',
  'helena',
  'miguel',
  'arthur',
  'bernardo',
  'heitor',
  'davi',
  'lorenzo',
  'theo',
  'samuel',
  'benjamin',
  'isaac',
  'enrico',
  'gael',
  'ravi',
]);
// Token seguinte que é cláusula/comercial/cor/estado não é sobrenome:
// "mariana insatisfeita" não vira nome composto, "gabriel problema" idem.
const SOBRENOME_STOP = new Set([
  ...ADDRESS_CLAUSE_TOKENS,
  ...ADDRESS_NON_PLACE_HEADS,
  ...VERBO_PESSOA.slice(3, -1).split('|'),
  'ficou',
  'segue',
  'continua',
  'parece',
  'feliz',
  'triste',
  'novo',
  'nova',
  'errado',
  'errada',
  'vencido',
  'vencida',
  'aprovado',
  'aprovada',
  'cancelado',
  'cancelada',
  'alto',
  'alta',
  'baixo',
  'baixa',
  'grande',
  'pequeno',
  'pequena',
  'azul',
  'verde',
  'vermelho',
  'vermelha',
  'preto',
  'preta',
  'branco',
  'branca',
  'amarelo',
  'amarela',
  'rosa',
  'cinza',
  'marrom',
  'laranja',
  'comercial',
  'premium',
  'técnica',
  'tecnica',
  'explicação',
  'explicacao',
  'vitória',
  'vitoria',
  'clara',
  'claro',
]);

// Nome raro (fora da lista) só entra com contexto forte; sujeito comum
// e vocativo genérico não viram pessoa ("sistema respondeu", "oi
// pessoal"). Prenome ambíguo solto segue fora, como na lista comum.
const NOME_RARO_STOP = new Set([
  ...NOME_LIVRE_STOP,
  ...SOBRENOME_STOP,
  'sistema',
  'produto',
  'fatura',
  'boleto',
  'pagamento',
  'cobrança',
  'cobranca',
  'pedido',
  'processo',
  'aplicativo',
  'site',
  'plataforma',
  'serviço',
  'servico',
  'pessoal',
  'gente',
  'turma',
  'time',
  'amigos',
  'amigas',
  'senhor',
  'senhora',
  'doutor',
  'doutora',
  'novamente',
  'tudo',
  'bem',
  'pela',
  'pelo',
  'esperança',
  'esperanca',
  // Sujeito comum do domínio (conversa comercial) fora da lista virava
  // pessoa antes de verbo ("o banco aprovou", "a casa ficou vazia",
  // "loja parceira, insatisfeita"): instituições/setores, documentos/
  // objetos e vocativo genérico preservados como cabeça. Sobrenome
  // coincidente depois de cabeça de nome é tratado em
  // SOBRENOME_COINCIDE_STOP; cabeça ambígua com contexto forte
  // ("casa silva, insatisfeita", "clara aprovou") é tratada em
  // ehNomeCabecaAmbigua/PRENOMES_AMBIGUOS.
  // Adjetivo de frase comum não é sobrenome ("marco legal").
  'legal',
  'geral',
  'final',
  'inicial',
  'principal',
  'atual',
  'histórico',
  'historico',
  'regulatório',
  'regulatorio',
  'civil',
  'penal',
  'contratual',
  'banco',
  'diretoria',
  'financeiro',
  'jurídico',
  'juridico',
  'gerência',
  'gerencia',
  'marketing',
  'operação',
  'operacao',
  'contabilidade',
  'transportadora',
  'imobiliária',
  'imobiliaria',
  'condomínio',
  'condominio',
  'escola',
  'hospital',
  'prefeitura',
  'governo',
  'loja',
  'clínica',
  'clinica',
  'agência',
  'agencia',
  'parceira',
  'parceiro',
  'fornecedor',
  'correio',
  'mercado',
  'relatório',
  'relatorio',
  'reunião',
  'reuniao',
  'entrega',
  'campanha',
  'anúncio',
  'anuncio',
  'mensagem',
  'resposta',
  'cor',
  'mail',
  'ligação',
  'ligacao',
  'visita',
  'orçamento',
  'orcamento',
  'promoção',
  'promocao',
  'estoque',
  'agenda',
  'calendário',
  'calendario',
  'tarefa',
  'projeto',
  'obra',
  'carro',
  'casa',
  'apartamento',
  'conta',
  'cartão',
  'cartao',
  'senha',
  'acesso',
  'tela',
  'computador',
  'internet',
  'telefone',
  'impressora',
  'amigo',
  'amiga',
  'colega',
  'vizinho',
  'vizinha',
]);

function ehNomeRaro(nome: string): boolean {
  return nome
    .toLowerCase()
    .split(/\s+/)
    .every((token, index) => !tokenBloqueiaNome(token, index, NOME_RARO_STOP));
}

/**
 * Composto com cabeça ambígua: prenome ambíguo + sobrenome válido
 * ("clara silva", "marco quaresma"; frase comum "marco legal" e
 * cláusula "clara explicação" bloqueiam) ou cabeça-sobrenome
 * coincidente + sobrenome candidato ("casa silva/quaresma", "branco silva";
 * "casa bonita"/"banco silva" preservados).
 */
function ehNomeCabecaAmbigua(nome: string): boolean {
  const tokens = nome.toLowerCase().split(/\s+/);
  if (tokens.length < 2) return false;
  const [cabeca, ...resto] = tokens;
  const sobrenome = resto.find((token) => !ADDRESS_PARTICLES.has(token));
  if (!sobrenome) return false;
  if (PRENOMES_AMBIGUOS.has(cabeca)) {
    return resto.every(
      (token, index) =>
        ADDRESS_PARTICLES.has(token) || !tokenBloqueiaNome(token, index + 1, NOME_RARO_STOP),
    );
  }
  const generoCabeca = cabeca.endsWith('o') ? 'o' : cabeca.endsWith('a') ? 'a' : null;
  if (!CABECA_SOBRENOME_AMBIGUA.has(cabeca) || !ehSobrenomeCandidato(sobrenome, generoCabeca)) {
    return false;
  }
  return resto.every(
    (token, index) =>
      ADDRESS_PARTICLES.has(token) ||
      ehSobrenomeCandidato(token, generoCabeca) ||
      !tokenBloqueiaNome(token, index + 1, NOME_RARO_STOP),
  );
}

// Cabeças comuns (instituição/setor e objeto/documento) por gênero
// gramatical. Com sobrenome candidato (conhecido ou fora da lista) e
// sentimento de gênero incompatível, a cabeça só pode ser sobrenome omitido de pessoa
// ("banco silva, insatisfeita", "clínica silva, insatisfeito",
// "carro silva, insatisfeita", "conta silva, insatisfeito"); com
// concordância pura ("banco silva, insatisfeito", "loja silva,
// insatisfeita", "carro silva, insatisfeito") a leitura comum segue
// plausível e preservada. Concordante só redige com contexto forte
// de pessoa: cláusula "cliente insatisfeito/a", rótulo
// cliente/contato/responsável/atendido, vocativo composto, dois
// sobrenomes candidatos ou (objeto) verbo de pessoa.
const INSTITUICAO_MASC = new Set([
  'banco',
  'jurídico',
  'juridico',
  'financeiro',
  'marketing',
  'condomínio',
  'condominio',
  'hospital',
  'governo',
  'correio',
  'mercado',
  'fornecedor',
  'parceiro',
]);
const INSTITUICAO_FEM = new Set([
  'diretoria',
  'gerência',
  'gerencia',
  'operação',
  'operacao',
  'contabilidade',
  'transportadora',
  'imobiliária',
  'imobiliaria',
  'escola',
  'prefeitura',
  'loja',
  'clínica',
  'clinica',
  'agência',
  'agencia',
  'parceira',
]);
const OBJETO_MASC = new Set([
  'carro',
  'valor',
  'portão',
  'portao',
  'preço',
  'preco',
  'cartão',
  'cartao',
  'telefone',
  'computador',
  'acesso',
  'apartamento',
  'relatório',
  'relatorio',
  'anúncio',
  'anuncio',
  'orçamento',
  'orcamento',
  'estoque',
  'calendário',
  'calendario',
  'projeto',
  'produto',
  'boleto',
  'pagamento',
  'pedido',
  'processo',
  'aplicativo',
  'site',
  'serviço',
  'servico',
  'sistema',
]);
const OBJETO_FEM = new Set([
  'conta',
  'tela',
  'internet',
  'impressora',
  'senha',
  'reunião',
  'reuniao',
  'entrega',
  'campanha',
  'mensagem',
  'resposta',
  'ligação',
  'ligacao',
  'visita',
  'promoção',
  'promocao',
  'agenda',
  'tarefa',
  'obra',
  'fatura',
  'cobrança',
  'cobranca',
  'plataforma',
]);

function generoCabecaComum(cabeca: string): 'o' | 'a' | null {
  if (INSTITUICAO_MASC.has(cabeca) || OBJETO_MASC.has(cabeca)) return 'o';
  if (INSTITUICAO_FEM.has(cabeca) || OBJETO_FEM.has(cabeca)) return 'a';
  return null;
}

function ehCabecaComumSobrenome(nome: string, apenasObjeto = false): boolean {
  const tokens = nome.toLowerCase().split(/\s+/);
  if (tokens.length < 2) return false;
  const [cabeca, ...resto] = tokens;
  const ehObjeto = OBJETO_MASC.has(cabeca) || OBJETO_FEM.has(cabeca);
  if (apenasObjeto ? !ehObjeto : generoCabecaComum(cabeca) === null) return false;
  const sobrenome = resto.find((token) => !ADDRESS_PARTICLES.has(token));
  const generoCabeca = generoCabecaComum(cabeca);
  if (!sobrenome || !ehSobrenomeCandidato(sobrenome, generoCabeca)) return false;
  return resto.every(
    (token, index) =>
      ADDRESS_PARTICLES.has(token) ||
      ehSobrenomeCandidato(token, generoCabeca) ||
      !tokenBloqueiaNome(token, index + 1, NOME_RARO_STOP),
  );
}

function ehObjetoSobrenome(nome: string): boolean {
  return ehCabecaComumSobrenome(nome, true);
}

// Sentimento de pessoa com gênero gramatical: além de
// (in)satisfeito/a, adjetivo de emoção concordando/divergindo da
// cabeça comum ("banco silva, revoltada" prova pessoa como
// "insatisfeita"; concordante puro "revoltado" segue ambíguo).
// Intensificador/negação antes do sentimento ("muito insatisfeita")
// não apaga a prova.
const SENTIMENTO_GENERO =
  '(?:insatisfeit|satisfeit|revoltad|chatead|preocupad|irritad|nervos|brav|cansad|decepcionad|frustrad|ansios|incomodad|aborrecid|indignad)';
const SENTIMENTO_PESSOA = `(?:${SENTIMENTO_GENERO}[oa]|feliz|triste|descontente)`;
const INTENSIFICADOR_SENTIMENTO =
  '(?:muito|bastante|bem|pouco|nada|não|nao|super|extremamente|totalmente|tão|tao)';

function ehCabecaComumSobrenomeGeneroDivergente(nome: string, sentimento: string): boolean {
  if (!ehCabecaComumSobrenome(nome)) return false;
  const tokens = nome.toLowerCase().split(/\s+/);
  const [cabeca, ...resto] = tokens;
  // Dois sobrenomes candidatos ("banco silva santos/quaresma xavier") ou
  // cláusula de cliente ("banco silva, cliente insatisfeito") provam pessoa
  // mesmo com gênero concordante.
  const sobrenomes = resto.filter((token) =>
    ehSobrenomeCandidato(token, generoCabecaComum(cabeca)),
  );
  if (sobrenomes.length >= 2 || /^cliente\b/i.test(sentimento)) return true;
  const generoCabeca = generoCabecaComum(cabeca);
  const generoSentimento = sentimento
    .toLowerCase()
    .match(new RegExp(`${SENTIMENTO_GENERO}([oa])\\b`))?.[1];
  return Boolean(generoSentimento && generoCabeca !== generoSentimento);
}

/**
 * Nome/endereço livres sem NER nem custo: contexto forte (verbo de
 * pessoa, "falei com", moradia/entrega, bairro), prenome comum com
 * sobrenome/vocativo, nome raro com verbo/vocativo pontuado/composto
 * solto antes de cláusula e cabeça ambígua (vitória/clara/rosa/marco,
 * casa/branco + sobrenome candidato) só com esse contexto forte.
 * Cabeça ambígua sem contexto, instituição/objeto com sobrenome e
 * gênero concordante puro ("banco/carro silva, insatisfeito") e cidade sem
 * contexto seguem limite declarado — fechar sem falso positivo em
 * massa exige NER/custo. Gênero incompatível (inclusive sentimento
 * ampliado/intensificado), cláusula/aposto de cliente, rótulo/
 * vocativo de pessoa, continuação de pessoa ou dois sobrenomes
 * candidatos redigem mesmo com gênero concordante.
 */
function redactNomeEnderecoLivre(text: string): string {
  let out = text.replace(
    new RegExp(`\\b(${NOME_LIVRE_CAP})(?=\\s+${VERBO_PESSOA}\\b)`, 'g'),
    (nome) => (ehNomeLivre(nome) ? '[nome removido]' : nome),
  );
  out = out.replace(
    new RegExp(
      `\\b([Ff]alei|[Cc]onversei|[Ll]iguei|[Rr]eunião|[Rr]euniao)(\\s+com\\s+)(${NOME_LIVRE_CAP})\\b`,
      'g',
    ),
    (trecho, verbo: string, meio: string, nome: string) =>
      ehNomeLivre(nome) ? `${verbo}${meio}[nome removido]` : trecho,
  );
  out = out.replace(
    /\b(falei|conversei|liguei)(\s+com\s+)([a-zà-öø-ÿ]+(?:\s+(?:de|da|do|das|dos)\s+[a-zà-öø-ÿ]+|\s+[a-zà-öø-ÿ]+))\b/gi,
    (trecho, verbo: string, meio: string, nome: string) =>
      ehNomeLivre(nome) ? `${verbo}${meio}[nome removido]` : trecho,
  );
  // Prenome ambíguo solto em contexto de interação ("falei com a
  // clara", "liguei para a vitória", "perguntei pela clara",
  // "encontrei a rosa"): objeto de conversa/ligação/procurei só pode
  // ser pessoa. Fecho temporal/preposicional evita adjetivo
  // prenominal ("clara explicação") e abstrato com complemento
  // ("marco legal", "vitória do time" — este último nem entra: só
  // clara entra no caminho de/sobre, onde "falei da vitória/
  // esperança/marco" segue leitura abstrata plausível).
  out = out.replace(
    /\b(falei|falou|falarei|falará|falarão|falando|conversei|conversou|conversarei|conversará|conversarão|conversando|liguei|ligou|ligarei|ligará|ligarão|ligando|reuni|reuniu|reunirei|reunirá|reunirão|reunindo|falamos|conversamos|ligamos|reunimos|falaria|falaríamos|falariam|conversaria|conversaríamos|conversariam|ligaria|ligaríamos|ligariam|reuniria|reuniríamos|reuniriam|(?:vou|vai|vamos|vão|irei|irá|iremos|irão|iria|iríamos|iriam)\s+(?:(?:já|logo|ainda|também|só|apenas|agora|hoje|amanhã|depois|cedo|sempre|nunca|talvez|mesmo|sim|antes|ontem|anteontem|tarde|aqui|ali|lá|aí|cá|perto|longe|dentro|fora|adiante|atrás|assim|então|enfim|bem|muito|pouco|bastante|demais|quase|somente|inclusive|sobretudo|depressa|devagar|direto|quiçá|porventura|jamais|acaso|tampouco|sequer|aliás|ademais|outrossim|afinal|outrora|melhor|mais|menos|mal|pior|tanto|quanto|tão|quão|oxalá|todavia|contudo|entretanto|porém|portanto|pois|mormente|acolá|além|aquém|acima|abaixo|diante|defronte|detrás|algures|alhures|nenhures|deveras|assaz|mui|sobremaneira|sobremodo|debalde|decerto|não|nem|muitíssimo|pouquíssimo|cedíssimo|tardíssimo|destarte|dessarte|antanho|agorinha|cedinho|devagarinho|rapidinho|pertinho|rapidíssimo|pertíssimo|longíssimo|junto|online|breve|súbito|embora|afora|rápido|manso|quieto|sozinho|presencial|remoto|virtual|digital|híbrido|síncrono|assíncrono|lento|calmo|tranquilo|atento|discreto|sereno|alegre|focado|concentrado|motivado|animado|confiante|seguro|firme|gentil|cordial|disposto|decidido|empenhado|dedicado|comprometido|entusiasmado|preparado|interessado|empolgado|orgulhoso|agradecido|pontual|assíduo|aplicado|esforçado|caprichoso|zeloso|cuidadoso|atencioso|prestativo|solícito|diligente|metódico|organizado|proativo|colaborativo|participativo|receptivo|acolhedor|respeitoso|educado|prestável|comunicativo|tolerante|flexível|adaptável|resiliente|perseverante|determinado|corajoso|otimista|esperançoso|generoso|solidário|leal|fiel|honesto|íntegro|sincero|transparente|empático|compreensivo|diplomático|equilibrado|sensato|contagiante|inspirador|motivador|encorajador|incentivador|estimulante|revigorante|edificante|cativante|envolvente|fascinante|de\s+olhos\s+firmes|de\s+ouvidos\s+abertos|com\s+a\s+mente\s+leve|com\s+o\s+espírito\s+leve|sem\s+receio\s+nenhum|sem\s+temor\s+nenhum|com\s+toda\s+a\s+energia|com\s+muita\s+energia|com\s+bastante\s+energia|com\s+grande\s+energia|de\s+forma\s+enérgica|de\s+maneira\s+enérgica|de\s+forma\s+firme|de\s+forma\s+constante|de\s+forma\s+perseverante|de\s+forma\s+tenaz|de\s+forma\s+resoluta|de\s+maneira\s+determinada|com\s+muita\s+determinação|de\s+forma\s+determinada|com\s+grande\s+determinação|com\s+bastante\s+determinação|com\s+toda\s+a\s+determinação|de\s+maneira\s+empenhada|com\s+muito\s+empenho|de\s+forma\s+empenhada|com\s+bastante\s+empenho|de\s+maneira\s+esforçada|com\s+muito\s+esforço|de\s+forma\s+esforçada|com\s+grande\s+esforço|com\s+bastante\s+esforço|com\s+todo\s+o\s+esforço|de\s+maneira\s+apurada|com\s+muito\s+apuro|de\s+forma\s+apurada|com\s+grande\s+apuro|com\s+bastante\s+apuro|com\s+todo\s+o\s+apuro|de\s+maneira\s+requintada|com\s+muito\s+requinte|de\s+forma\s+requintada|com\s+grande\s+requinte|com\s+bastante\s+requinte|com\s+todo\s+o\s+requinte|de\s+maneira\s+fina|com\s+muita\s+fineza|de\s+forma\s+fina|com\s+grande\s+fineza|com\s+bastante\s+fineza|com\s+toda\s+a\s+fineza|de\s+maneira\s+sutil|de\s+maneira\s+elegante|de\s+maneira\s+distinta|de\s+maneira\s+sofisticada|de\s+maneira\s+refinada|de\s+maneira\s+polida|de\s+maneira\s+urbana|de\s+maneira\s+civilizada|de\s+maneira\s+graciosa|de\s+maneira\s+encantadora|de\s+maneira\s+carismática|de\s+maneira\s+magnética|de\s+maneira\s+fascinante|de\s+maneira\s+admirável|de\s+maneira\s+reverente|de\s+maneira\s+venerável|de\s+maneira\s+estimável|de\s+maneira\s+considerada|de\s+maneira\s+deferente|de\s+maneira\s+honrosa|com\s+muita\s+sutileza|com\s+muita\s+elegância|com\s+muita\s+distinção|com\s+muita\s+sofisticação|com\s+muito\s+refinamento|com\s+muita\s+polidez|com\s+muita\s+urbanidade|com\s+muita\s+civilidade|com\s+muita\s+graciosidade|com\s+muito\s+encantamento|com\s+muito\s+carisma|com\s+muito\s+magnetismo|com\s+muito\s+fascínio|com\s+muita\s+admiração|com\s+muita\s+reverência|com\s+muita\s+veneração|com\s+muita\s+estima|com\s+muita\s+consideração|com\s+muita\s+deferência|com\s+muita\s+honra|de\s+forma\s+sutil|de\s+forma\s+elegante|de\s+forma\s+distinta|de\s+forma\s+sofisticada|de\s+forma\s+refinada|de\s+forma\s+polida|de\s+forma\s+urbana|de\s+forma\s+civilizada|de\s+forma\s+graciosa|de\s+forma\s+encantadora|de\s+forma\s+carismática|de\s+forma\s+magnética|de\s+forma\s+fascinante|de\s+forma\s+admirável|de\s+forma\s+reverente|de\s+forma\s+venerável|de\s+forma\s+estimável|de\s+forma\s+considerada|de\s+forma\s+deferente|de\s+forma\s+honrosa|com\s+grande\s+sutileza|com\s+grande\s+elegância|com\s+grande\s+distinção|com\s+grande\s+sofisticação|com\s+grande\s+refinamento|com\s+grande\s+polidez|com\s+grande\s+urbanidade|com\s+grande\s+civilidade|com\s+grande\s+graciosidade|com\s+grande\s+encantamento|com\s+grande\s+carisma|com\s+grande\s+magnetismo|com\s+grande\s+fascínio|com\s+grande\s+admiração|com\s+grande\s+reverência|com\s+grande\s+veneração|com\s+grande\s+estima|com\s+grande\s+consideração|com\s+grande\s+deferência|com\s+grande\s+honra|com\s+bastante\s+sutileza|com\s+bastante\s+elegância|com\s+bastante\s+distinção|com\s+bastante\s+sofisticação|com\s+bastante\s+refinamento|com\s+bastante\s+polidez|com\s+bastante\s+urbanidade|com\s+bastante\s+civilidade|com\s+bastante\s+graciosidade|com\s+bastante\s+encantamento|com\s+bastante\s+carisma|com\s+bastante\s+magnetismo|com\s+bastante\s+fascínio|com\s+bastante\s+admiração|com\s+bastante\s+reverência|com\s+bastante\s+veneração|com\s+bastante\s+estima|com\s+bastante\s+consideração|com\s+bastante\s+deferência|com\s+bastante\s+honra|com\s+toda\s+a\s+sutileza|com\s+toda\s+a\s+elegância|com\s+toda\s+a\s+distinção|com\s+toda\s+a\s+sofisticação|com\s+todo\s+o\s+refinamento|com\s+toda\s+a\s+polidez|com\s+toda\s+a\s+urbanidade|com\s+toda\s+a\s+civilidade|com\s+toda\s+a\s+graciosidade|com\s+todo\s+o\s+encantamento|com\s+todo\s+o\s+carisma|com\s+todo\s+o\s+magnetismo|com\s+todo\s+o\s+fascínio|com\s+toda\s+a\s+admiração|com\s+toda\s+a\s+reverência|com\s+toda\s+a\s+veneração|com\s+toda\s+a\s+estima|com\s+toda\s+a\s+consideração|com\s+toda\s+a\s+deferência|com\s+toda\s+a\s+honra|de\s+coração\s+firme|de\s+sorriso\s+sereno|com\s+o\s+coração\s+firme|de\s+alma\s+firme|de\s+olhos\s+tranquilos|de\s+ouvidos\s+firmes|de\s+olhos\s+vivos|de\s+ouvidos\s+ligados|com\s+a\s+mente\s+focada|com\s+o\s+espírito\s+aberto|sem\s+receio\s+algum|sem\s+temor\s+algum|com\s+toda\s+a\s+disposição|com\s+muita\s+disposição|com\s+bastante\s+dedicação|com\s+grande\s+cuidado|de\s+forma\s+dedicada|de\s+maneira\s+dedicada|de\s+forma\s+cuidadosa|com\s+a\s+alma\s+serena|de\s+coração\s+disposto|de\s+sorriso\s+leve|com\s+o\s+coração\s+sereno|de\s+alma\s+serena|de\s+olhos\s+serenos|de\s+portas\s+abertas|de\s+coração\s+leve|de\s+alma\s+leve|com\s+a\s+cabeça\s+fria|com\s+o\s+coração\s+tranquilo|sem\s+pressa\s+nenhuma|sem\s+nenhuma\s+pressa|sob\s+hipótese\s+alguma|de\s+maneira\s+alguma|com\s+toda\s+a\s+atenção|com\s+muita\s+atenção|com\s+bastante\s+cuidado|com\s+todo\s+o\s+empenho|com\s+grande\s+empenho|de\s+forma\s+tranquila|de\s+forma\s+responsável|de\s+forma\s+comprometida|de\s+forma\s+aplicada|de\s+forma\s+primorosa|de\s+forma\s+esmerada|de\s+forma\s+minuciosa|de\s+maneira\s+tranquila|de\s+maneira\s+responsável|de\s+maneira\s+comprometida|de\s+maneira\s+aplicada|de\s+maneira\s+primorosa|de\s+maneira\s+esmerada|de\s+maneira\s+minuciosa|de\s+forma\s+calma|com\s+espírito\s+leve|de\s+peito\s+leve|de\s+braços\s+cruzados|de\s+olhos\s+bem\s+abertos|de\s+ouvidos\s+bem\s+abertos|com\s+a\s+mente\s+aberta|com\s+a\s+mente\s+tranquila|com\s+o\s+espírito\s+tranquilo|sem\s+pressa\s+alguma|sem\s+nenhuma\s+dúvida|com\s+toda\s+a\s+paciência|com\s+muita\s+paciência|com\s+bastante\s+atenção|com\s+todo\s+o\s+zelo|de\s+maneira\s+zelosa|com\s+muito\s+zelo|de\s+forma\s+zelosa|de\s+maneira\s+afincada|de\s+maneira\s+devotada|de\s+maneira\s+fervorosa|de\s+maneira\s+entusiasmada|de\s+maneira\s+animada|de\s+maneira\s+vigorosa|de\s+maneira\s+aguerrida|de\s+maneira\s+brava|de\s+maneira\s+corajosa|de\s+maneira\s+ousada|de\s+maneira\s+audaciosa|de\s+maneira\s+intrépida|de\s+maneira\s+destemida|de\s+maneira\s+firme|de\s+maneira\s+constante|de\s+maneira\s+perseverante|de\s+maneira\s+tenaz|de\s+maneira\s+resoluta|com\s+muito\s+afinco|com\s+muita\s+devoção|com\s+muito\s+fervor|com\s+muito\s+entusiasmo|com\s+muito\s+ânimo|com\s+muito\s+vigor|com\s+muita\s+garra|com\s+muita\s+bravura|com\s+muita\s+coragem|com\s+muita\s+ousadia|com\s+muita\s+audácia|com\s+muita\s+intrepidez|com\s+muito\s+destemor|com\s+muita\s+firmeza|com\s+muita\s+constância|com\s+muita\s+perseverança|com\s+muita\s+tenacidade|com\s+muita\s+resolução|de\s+forma\s+afincada|de\s+forma\s+devotada|de\s+forma\s+fervorosa|de\s+forma\s+entusiasmada|de\s+forma\s+animada|de\s+forma\s+vigorosa|de\s+forma\s+aguerrida|de\s+forma\s+brava|de\s+forma\s+corajosa|de\s+forma\s+ousada|de\s+forma\s+audaciosa|de\s+forma\s+intrépida|de\s+forma\s+destemida|com\s+grande\s+afinco|com\s+grande\s+devoção|com\s+grande\s+fervor|com\s+grande\s+entusiasmo|com\s+grande\s+ânimo|com\s+grande\s+vigor|com\s+grande\s+garra|com\s+grande\s+bravura|com\s+grande\s+coragem|com\s+grande\s+ousadia|com\s+grande\s+audácia|com\s+grande\s+intrepidez|com\s+grande\s+destemor|com\s+grande\s+firmeza|com\s+grande\s+constância|com\s+grande\s+perseverança|com\s+grande\s+tenacidade|com\s+grande\s+resolução|com\s+bastante\s+afinco|com\s+bastante\s+devoção|com\s+bastante\s+fervor|com\s+bastante\s+entusiasmo|com\s+bastante\s+ânimo|com\s+bastante\s+vigor|com\s+bastante\s+garra|com\s+bastante\s+bravura|com\s+bastante\s+coragem|com\s+bastante\s+ousadia|com\s+bastante\s+audácia|com\s+bastante\s+intrepidez|com\s+bastante\s+destemor|com\s+bastante\s+firmeza|com\s+bastante\s+constância|com\s+bastante\s+perseverança|com\s+bastante\s+tenacidade|com\s+bastante\s+resolução|com\s+todo\s+o\s+afinco|com\s+toda\s+a\s+devoção|com\s+todo\s+o\s+fervor|com\s+todo\s+o\s+entusiasmo|com\s+todo\s+o\s+ânimo|com\s+todo\s+o\s+vigor|com\s+toda\s+a\s+garra|com\s+toda\s+a\s+bravura|com\s+toda\s+a\s+coragem|com\s+toda\s+a\s+ousadia|com\s+toda\s+a\s+audácia|com\s+toda\s+a\s+intrepidez|com\s+todo\s+o\s+destemor|com\s+toda\s+a\s+firmeza|com\s+toda\s+a\s+constância|com\s+toda\s+a\s+perseverança|com\s+toda\s+a\s+tenacidade|com\s+toda\s+a\s+resolução|com\s+grande\s+zelo|de\s+forma\s+serena|com\s+o\s+coração\s+aberto|com\s+os\s+braços\s+abertos|com\s+muita\s+calma|com\s+bastante\s+calma|de\s+espírito\s+leve|sem\s+medo\s+nenhum|com\s+toda\s+a\s+confiança|com\s+muita\s+confiança|de\s+forma\s+confiante|com\s+toda\s+a\s+serenidade|de\s+boa\s+vontade|sem\s+medo\s+algum|com\s+muita\s+serenidade|de\s+maneira\s+leve|com\s+boa\s+vontade|com\s+muito\s+carinho|de\s+forma\s+carinhosa|com\s+toda\s+a\s+gentileza|de\s+forma\s+gentil|com\s+muita\s+gentileza|de\s+maneira\s+gentil|com\s+bastante\s+serenidade|com\s+bastante\s+carinho|de\s+maneira\s+carinhosa|com\s+muita\s+leveza|com\s+bastante\s+gentileza|com\s+muita\s+delicadeza|de\s+maneira\s+delicada|com\s+bastante\s+leveza|com\s+muita\s+ternura|de\s+maneira\s+terna|com\s+bastante\s+delicadeza|de\s+forma\s+delicada|com\s+bastante\s+ternura|de\s+forma\s+terna|com\s+muita\s+doçura|de\s+maneira\s+doce|com\s+bastante\s+doçura|de\s+forma\s+doce|com\s+muito\s+afeto|de\s+maneira\s+afetuosa|com\s+bastante\s+afeto|de\s+forma\s+afetuosa|com\s+todo\s+o\s+afeto|com\s+toda\s+a\s+doçura|com\s+grande\s+afeto|de\s+forma\s+afetiva|de\s+maneira\s+afetiva|com\s+grande\s+doçura|com\s+toda\s+a\s+ternura|com\s+grande\s+ternura|de\s+maneira\s+amorosa|com\s+muito\s+amor|de\s+forma\s+amorosa|com\s+grande\s+carinho|com\s+todo\s+o\s+amor|com\s+bastante\s+amor|com\s+grande\s+amor|com\s+toda\s+a\s+afeição|com\s+grande\s+afeição|com\s+muito\s+apreço|com\s+grande\s+apreço|de\s+maneira\s+calorosa|com\s+bastante\s+afeição|com\s+todo\s+o\s+apreço|com\s+bastante\s+apreço|de\s+forma\s+calorosa|de\s+maneira\s+acolhedora|com\s+muito\s+acolhimento|de\s+forma\s+acolhedora|com\s+grande\s+acolhimento|com\s+bastante\s+acolhimento|com\s+todo\s+o\s+acolhimento|de\s+maneira\s+receptiva|com\s+muita\s+receptividade|de\s+forma\s+receptiva|com\s+grande\s+receptividade|com\s+bastante\s+receptividade|com\s+toda\s+a\s+receptividade|de\s+maneira\s+hospitaleira|com\s+muita\s+hospitalidade|de\s+forma\s+hospitaleira|com\s+grande\s+hospitalidade|com\s+bastante\s+hospitalidade|com\s+toda\s+a\s+hospitalidade|de\s+maneira\s+cordial|com\s+muita\s+cordialidade|de\s+forma\s+cordial|com\s+grande\s+cordialidade|com\s+bastante\s+cordialidade|com\s+toda\s+a\s+cordialidade|de\s+maneira\s+amável|com\s+muita\s+amabilidade|de\s+forma\s+amável|com\s+grande\s+amabilidade|com\s+bastante\s+amabilidade|com\s+toda\s+a\s+amabilidade|de\s+maneira\s+simpática|de\s+maneira\s+afável|de\s+maneira\s+amigável|de\s+maneira\s+cortês|de\s+maneira\s+educada|de\s+maneira\s+generosa|de\s+maneira\s+bondosa|de\s+maneira\s+benevolente|de\s+maneira\s+altruísta|de\s+maneira\s+solidária|com\s+muita\s+simpatia|com\s+muita\s+afabilidade|com\s+muita\s+amigabilidade|com\s+muita\s+cortesia|com\s+muita\s+educação|com\s+muita\s+generosidade|com\s+muita\s+bondade|com\s+muita\s+benevolência|com\s+muito\s+altruísmo|com\s+muita\s+solidariedade|de\s+forma\s+simpática|de\s+forma\s+afável|de\s+forma\s+amigável|de\s+forma\s+cortês|de\s+forma\s+educada|de\s+forma\s+generosa|de\s+forma\s+bondosa|de\s+forma\s+benevolente|de\s+forma\s+altruísta|de\s+forma\s+solidária|com\s+grande\s+simpatia|com\s+grande\s+afabilidade|com\s+grande\s+amigabilidade|com\s+grande\s+cortesia|com\s+grande\s+educação|com\s+grande\s+generosidade|com\s+grande\s+bondade|com\s+grande\s+benevolência|com\s+grande\s+altruísmo|com\s+grande\s+solidariedade|com\s+bastante\s+simpatia|com\s+bastante\s+afabilidade|com\s+bastante\s+amigabilidade|com\s+bastante\s+cortesia|com\s+bastante\s+educação|com\s+bastante\s+generosidade|com\s+bastante\s+bondade|com\s+bastante\s+benevolência|com\s+bastante\s+altruísmo|com\s+bastante\s+solidariedade|com\s+toda\s+a\s+simpatia|com\s+toda\s+a\s+afabilidade|com\s+toda\s+a\s+amigabilidade|com\s+toda\s+a\s+cortesia|com\s+toda\s+a\s+educação|com\s+toda\s+a\s+generosidade|com\s+toda\s+a\s+bondade|com\s+toda\s+a\s+benevolência|com\s+todo\s+o\s+altruísmo|com\s+toda\s+a\s+solidariedade|de\s+maneira\s+prestativa|de\s+maneira\s+solícita|com\s+muita\s+prestatividade|com\s+muita\s+solicitude|de\s+forma\s+prestativa|de\s+forma\s+solícita|com\s+grande\s+prestatividade|com\s+grande\s+solicitude|com\s+bastante\s+prestatividade|com\s+bastante\s+solicitude|com\s+toda\s+a\s+prestatividade|com\s+toda\s+a\s+solicitude|de\s+maneira\s+diligente|com\s+muita\s+diligência|de\s+forma\s+diligente|com\s+grande\s+diligência|com\s+bastante\s+diligência|com\s+toda\s+a\s+diligência|de\s+maneira\s+caprichosa|de\s+maneira\s+organizada|de\s+maneira\s+pontual|de\s+maneira\s+metódica|de\s+maneira\s+rigorosa|de\s+maneira\s+criteriosa|de\s+maneira\s+cautelosa|de\s+maneira\s+prudente|de\s+maneira\s+sensata|de\s+maneira\s+equilibrada|de\s+maneira\s+ponderada|com\s+muito\s+capricho|com\s+muita\s+organização|com\s+muita\s+pontualidade|com\s+muito\s+método|com\s+muito\s+rigor|com\s+muito\s+critério|com\s+muita\s+cautela|com\s+muita\s+prudência|com\s+muita\s+sensatez|com\s+muito\s+equilíbrio|com\s+muita\s+ponderação|com\s+muita\s+tranquilidade|com\s+muita\s+responsabilidade|com\s+muito\s+compromisso|com\s+muita\s+aplicação|com\s+muito\s+primor|com\s+muito\s+esmero|com\s+muita\s+minúcia|de\s+forma\s+caprichosa|de\s+forma\s+organizada|de\s+forma\s+pontual|de\s+forma\s+metódica|de\s+forma\s+rigorosa|de\s+forma\s+criteriosa|de\s+forma\s+cautelosa|de\s+forma\s+prudente|de\s+forma\s+sensata|de\s+forma\s+equilibrada|de\s+forma\s+ponderada|com\s+grande\s+capricho|com\s+grande\s+organização|com\s+grande\s+pontualidade|com\s+grande\s+método|com\s+grande\s+rigor|com\s+grande\s+critério|com\s+grande\s+cautela|com\s+grande\s+prudência|com\s+grande\s+sensatez|com\s+grande\s+equilíbrio|com\s+grande\s+ponderação|com\s+grande\s+tranquilidade|com\s+grande\s+responsabilidade|com\s+grande\s+compromisso|com\s+grande\s+aplicação|com\s+grande\s+primor|com\s+grande\s+esmero|com\s+grande\s+minúcia|com\s+bastante\s+capricho|com\s+bastante\s+organização|com\s+bastante\s+pontualidade|com\s+bastante\s+método|com\s+bastante\s+rigor|com\s+bastante\s+critério|com\s+bastante\s+cautela|com\s+bastante\s+prudência|com\s+bastante\s+sensatez|com\s+bastante\s+equilíbrio|com\s+bastante\s+ponderação|com\s+bastante\s+tranquilidade|com\s+bastante\s+responsabilidade|com\s+bastante\s+compromisso|com\s+bastante\s+aplicação|com\s+bastante\s+primor|com\s+bastante\s+esmero|com\s+bastante\s+minúcia|com\s+todo\s+o\s+capricho|com\s+toda\s+a\s+organização|com\s+toda\s+a\s+pontualidade|com\s+todo\s+o\s+método|com\s+todo\s+o\s+rigor|com\s+todo\s+o\s+critério|com\s+toda\s+a\s+cautela|com\s+toda\s+a\s+prudência|com\s+toda\s+a\s+sensatez|com\s+todo\s+o\s+equilíbrio|com\s+toda\s+a\s+ponderação|com\s+toda\s+a\s+tranquilidade|com\s+toda\s+a\s+responsabilidade|com\s+todo\s+o\s+compromisso|com\s+toda\s+a\s+aplicação|com\s+todo\s+o\s+primor|com\s+todo\s+o\s+esmero|com\s+toda\s+a\s+minúcia|de\s+maneira\s+detalhada|com\s+muito\s+detalhe|de\s+forma\s+detalhada|com\s+grande\s+detalhe|com\s+bastante\s+detalhe|com\s+todo\s+o\s+detalhe|de\s+maneira\s+serena|de\s+forma\s+leve|de\s+peito\s+tranquilo|com\s+a\s+alma\s+leve|de\s+coração\s+tranquilo|de\s+olhos\s+atentos|de\s+ouvidos\s+atentos|com\s+a\s+mente\s+serena|com\s+o\s+espírito\s+sereno|sem\s+qualquer\s+pressa|sem\s+qualquer\s+dúvida|com\s+toda\s+a\s+dedicação|com\s+muita\s+dedicação|com\s+bastante\s+zelo|com\s+grande\s+dedicação|de\s+forma\s+paciente|de\s+maneira\s+paciente|de\s+forma\s+atenta|de\s+peito\s+sereno|com\s+a\s+alma\s+tranquila|de\s+coração\s+sereno|de\s+sorriso\s+aberto|com\s+o\s+coração\s+leve|de\s+alma\s+tranquila|em\s+boa\s+hora|na\s+hora\s+exata|no\s+momento\s+exato|em\s+momento\s+oportuno|custe\s+o\s+que\s+custar|por\s+bem\s+ou\s+por\s+mal|de\s+uma\s+forma\s+ou\s+de\s+outra|querendo\s+ou\s+não|gostando\s+ou\s+não|de\s+bom\s+humor|de\s+mau\s+humor|em\s+alto\s+e\s+bom\s+som|a\s+plenos\s+pulmões|de\s+peito\s+aberto|de\s+coração\s+aberto|com\s+toda\s+a\s+calma|com\s+calma|com\s+paciência|com\s+cuidado|de\s+mãos\s+dadas|de\s+braços\s+abertos|de\s+cabeça\s+erguida|de\s+olhos\s+fechados|com\s+todo\s+o\s+respeito|com\s+toda\s+a\s+certeza|com\s+todo\s+o\s+carinho|com\s+todo\s+o\s+cuidado|a\s+passos\s+largos|em\s+ritmo\s+acelerado|sem\s+sombra\s+de\s+dúvida|sem\s+medo\s+de\s+errar|por\s+via\s+de\s+regra|em\s+linhas\s+gerais|de\s+um\s+modo\s+geral|a\s+bem\s+da\s+verdade|em\s+última\s+análise|ao\s+pé\s+da\s+letra|com\s+os\s+pés\s+no\s+chão|de\s+vez\s+em\s+quando|daqui\s+a\s+pouco|o\s+quanto\s+antes|de\s+novo|em\s+breve|sem\s+dúvida|com\s+certeza|mais\s+tarde|de\s+imediato|por\s+enquanto|às\s+vezes|em\s+seguida|de\s+repente|por\s+acaso|sem\s+falta|com\s+urgência|de\s+pressa|pela\s+manhã|pela\s+tarde|à\s+noite|logo\s+mais|a\s+qualquer\s+momento|a\s+todo\s+momento|a\s+qualquer\s+hora|em\s+algum\s+momento|em\s+outro\s+momento|em\s+pouco\s+tempo|dentro\s+em\s+pouco|em\s+instantes|por\s+ora|por\s+agora|neste\s+momento|nesse\s+momento|ao\s+mesmo\s+tempo|de\s+tempos\s+em\s+tempos|de\s+quando\s+em\s+quando|de\s+hora\s+em\s+hora|a\s+qualquer\s+instante|de\s+qualquer\s+forma|de\s+qualquer\s+jeito|por\s+via\s+das\s+dúvidas|antes\s+de\s+mais\s+nada|de\s+uma\s+vez|desde\s+já|a\s+partir\s+de\s+agora|daqui\s+em\s+diante|de\s+agora\s+em\s+diante|de\s+hoje\s+em\s+diante|em\s+primeiro\s+lugar|em\s+segundo\s+lugar|por\s+fim|ao\s+final|no\s+final|a\s+seguir|de\s+propósito|sem\s+querer|por\s+engano|em\s+silêncio|em\s+voz\s+alta|em\s+voz\s+baixa|de\s+bom\s+grado|a\s+contragosto|em\s+geral|em\s+particular|em\s+especial|de\s+qualquer\s+maneira|de\s+qualquer\s+modo|em\s+todo\s+caso|de\s+todo\s+modo|de\s+antemão|com\s+antecedência|em\s+cima\s+da\s+hora|de\s+última\s+hora|sem\s+demora|de\s+pronto|a\s+tempo|de\s+manhã|de\s+tarde|de\s+noite|de\s+madrugada|ao\s+amanhecer|ao\s+entardecer|ao\s+anoitecer|aos\s+poucos|pouco\s+a\s+pouco|passo\s+a\s+passo|mais\s+uma\s+vez|outra\s+vez|de\s+uma\s+só\s+vez|de\s+vez|a\s+sério|de\s+verdade|para\s+valer|por\s+descuido|por\s+distração|a\s+todo\s+custo|por\s+completo|por\s+inteiro|em\s+definitivo|a\s+longo\s+prazo|a\s+curto\s+prazo|a\s+médio\s+prazo|em\s+contrapartida|em\s+compensação|ao\s+contrário|a\s+princípio|em\s+princípio|a\s+rigor|em\s+tese|na\s+prática|no\s+fundo|por\s+sorte|por\s+azar|por\s+pouco|em\s+excesso|em\s+demasia|à\s+vontade|a\s+pedido|no\s+dia\s+seguinte|ao\s+cair\s+da\s+noite|de\s+toda\s+sorte|a\s+toda\s+hora|a\s+todo\s+instante|a\s+qualquer\s+custo|a\s+qualquer\s+preço|a\s+qualquer\s+tempo|em\s+qualquer\s+caso|em\s+hipótese\s+alguma|de\s+forma\s+alguma|de\s+jeito\s+nenhum|na\s+hora\s+certa|no\s+momento\s+certo|em\s+tempo\s+hábil|a\s+todo\s+vapor|a\s+toda\s+velocidade|fora\s+de\s+hora|a\s+seu\s+tempo|no\s+devido\s+tempo|ao\s+longo\s+do\s+tempo|dia\s+após\s+dia|dia\s+a\s+dia|hora\s+após\s+hora|de\s+dia\s+em\s+dia|de\s+mês\s+em\s+mês|vez\s+por\s+outra|uma\s+vez\s+ou\s+outra|muitas\s+vezes|em\s+tempo\s+real|a\s+qualquer\s+minuto|de\s+hora\s+marcada|em\s+cima\s+do\s+lance|de\s+última\s+hora|a\s+todo\s+tempo|o\s+tempo\s+todo|em\s+qualquer\s+momento|de\s+instante\s+em\s+instante|de\s+minuto\s+em\s+minuto|de\s+segundo\s+em\s+segundo|em\s+questão\s+de\s+minutos|em\s+questão\s+de\s+segundos|num\s+piscar\s+de\s+olhos|de\s+súbito|de\s+chofre|de\s+improviso|de\s+surpresa|sem\s+aviso|de\s+caso\s+pensado|lado\s+a\s+lado|cara\s+a\s+cara|frente\s+a\s+frente|em\s+conjunto|em\s+parceria|de\s+perto|[a-zà-öø-ÿ]+mente)\s+){0,2}(?:falar|conversar|ligar|reunir))(\s+com\s+(?:a\s+|o\s+)?)(clara|rosa|vitória|vitoria|esperança|esperanca|marco)(?=\s+(?:(?:ontem|hoje|agora|cedo|depois|sobre|com|e|que|para|pra|por|no|na|durante)\b|amanhã(?![a-zà-öø-ÿ]))|[,.;!?]|\s*$)/gi,
    (_trecho, verbo: string, meio: string) => `${verbo}${meio}[nome removido]`,
  );
  out = out.replace(
    /\b(liguei|ligou|ligarei|ligará|ligarão|ligando|chamei|chamou|chamarei|chamará|chamarão|chamando|perguntei|perguntou|perguntarei|perguntará|perguntarão|perguntando|avisei|avisou|avisarei|avisará|avisarão|avisando|informei|informou|informarei|informará|informarão|informando|ligamos|chamamos|perguntamos|avisamos|informamos|ligaria|ligaríamos|ligariam|chamaria|chamaríamos|chamariam|perguntaria|perguntaríamos|perguntariam|avisaria|avisaríamos|avisariam|informaria|informaríamos|informariam|(?:vou|vai|vamos|vão|irei|irá|iremos|irão|iria|iríamos|iriam)\s+(?:(?:já|logo|ainda|também|só|apenas|agora|hoje|amanhã|depois|cedo|sempre|nunca|talvez|mesmo|sim|antes|ontem|anteontem|tarde|aqui|ali|lá|aí|cá|perto|longe|dentro|fora|adiante|atrás|assim|então|enfim|bem|muito|pouco|bastante|demais|quase|somente|inclusive|sobretudo|depressa|devagar|direto|quiçá|porventura|jamais|acaso|tampouco|sequer|aliás|ademais|outrossim|afinal|outrora|melhor|mais|menos|mal|pior|tanto|quanto|tão|quão|oxalá|todavia|contudo|entretanto|porém|portanto|pois|mormente|acolá|além|aquém|acima|abaixo|diante|defronte|detrás|algures|alhures|nenhures|deveras|assaz|mui|sobremaneira|sobremodo|debalde|decerto|não|nem|muitíssimo|pouquíssimo|cedíssimo|tardíssimo|destarte|dessarte|antanho|agorinha|cedinho|devagarinho|rapidinho|pertinho|rapidíssimo|pertíssimo|longíssimo|junto|online|breve|súbito|embora|afora|rápido|manso|quieto|sozinho|presencial|remoto|virtual|digital|híbrido|síncrono|assíncrono|lento|calmo|tranquilo|atento|discreto|sereno|alegre|focado|concentrado|motivado|animado|confiante|seguro|firme|gentil|cordial|disposto|decidido|empenhado|dedicado|comprometido|entusiasmado|preparado|interessado|empolgado|orgulhoso|agradecido|pontual|assíduo|aplicado|esforçado|caprichoso|zeloso|cuidadoso|atencioso|prestativo|solícito|diligente|metódico|organizado|proativo|colaborativo|participativo|receptivo|acolhedor|respeitoso|educado|prestável|comunicativo|tolerante|flexível|adaptável|resiliente|perseverante|determinado|corajoso|otimista|esperançoso|generoso|solidário|leal|fiel|honesto|íntegro|sincero|transparente|empático|compreensivo|diplomático|equilibrado|sensato|contagiante|inspirador|motivador|encorajador|incentivador|estimulante|revigorante|edificante|cativante|envolvente|fascinante|de\s+olhos\s+firmes|de\s+ouvidos\s+abertos|com\s+a\s+mente\s+leve|com\s+o\s+espírito\s+leve|sem\s+receio\s+nenhum|sem\s+temor\s+nenhum|com\s+toda\s+a\s+energia|com\s+muita\s+energia|com\s+bastante\s+energia|com\s+grande\s+energia|de\s+forma\s+enérgica|de\s+maneira\s+enérgica|de\s+forma\s+firme|de\s+forma\s+constante|de\s+forma\s+perseverante|de\s+forma\s+tenaz|de\s+forma\s+resoluta|de\s+maneira\s+determinada|com\s+muita\s+determinação|de\s+forma\s+determinada|com\s+grande\s+determinação|com\s+bastante\s+determinação|com\s+toda\s+a\s+determinação|de\s+maneira\s+empenhada|com\s+muito\s+empenho|de\s+forma\s+empenhada|com\s+bastante\s+empenho|de\s+maneira\s+esforçada|com\s+muito\s+esforço|de\s+forma\s+esforçada|com\s+grande\s+esforço|com\s+bastante\s+esforço|com\s+todo\s+o\s+esforço|de\s+maneira\s+apurada|com\s+muito\s+apuro|de\s+forma\s+apurada|com\s+grande\s+apuro|com\s+bastante\s+apuro|com\s+todo\s+o\s+apuro|de\s+maneira\s+requintada|com\s+muito\s+requinte|de\s+forma\s+requintada|com\s+grande\s+requinte|com\s+bastante\s+requinte|com\s+todo\s+o\s+requinte|de\s+maneira\s+fina|com\s+muita\s+fineza|de\s+forma\s+fina|com\s+grande\s+fineza|com\s+bastante\s+fineza|com\s+toda\s+a\s+fineza|de\s+maneira\s+sutil|de\s+maneira\s+elegante|de\s+maneira\s+distinta|de\s+maneira\s+sofisticada|de\s+maneira\s+refinada|de\s+maneira\s+polida|de\s+maneira\s+urbana|de\s+maneira\s+civilizada|de\s+maneira\s+graciosa|de\s+maneira\s+encantadora|de\s+maneira\s+carismática|de\s+maneira\s+magnética|de\s+maneira\s+fascinante|de\s+maneira\s+admirável|de\s+maneira\s+reverente|de\s+maneira\s+venerável|de\s+maneira\s+estimável|de\s+maneira\s+considerada|de\s+maneira\s+deferente|de\s+maneira\s+honrosa|com\s+muita\s+sutileza|com\s+muita\s+elegância|com\s+muita\s+distinção|com\s+muita\s+sofisticação|com\s+muito\s+refinamento|com\s+muita\s+polidez|com\s+muita\s+urbanidade|com\s+muita\s+civilidade|com\s+muita\s+graciosidade|com\s+muito\s+encantamento|com\s+muito\s+carisma|com\s+muito\s+magnetismo|com\s+muito\s+fascínio|com\s+muita\s+admiração|com\s+muita\s+reverência|com\s+muita\s+veneração|com\s+muita\s+estima|com\s+muita\s+consideração|com\s+muita\s+deferência|com\s+muita\s+honra|de\s+forma\s+sutil|de\s+forma\s+elegante|de\s+forma\s+distinta|de\s+forma\s+sofisticada|de\s+forma\s+refinada|de\s+forma\s+polida|de\s+forma\s+urbana|de\s+forma\s+civilizada|de\s+forma\s+graciosa|de\s+forma\s+encantadora|de\s+forma\s+carismática|de\s+forma\s+magnética|de\s+forma\s+fascinante|de\s+forma\s+admirável|de\s+forma\s+reverente|de\s+forma\s+venerável|de\s+forma\s+estimável|de\s+forma\s+considerada|de\s+forma\s+deferente|de\s+forma\s+honrosa|com\s+grande\s+sutileza|com\s+grande\s+elegância|com\s+grande\s+distinção|com\s+grande\s+sofisticação|com\s+grande\s+refinamento|com\s+grande\s+polidez|com\s+grande\s+urbanidade|com\s+grande\s+civilidade|com\s+grande\s+graciosidade|com\s+grande\s+encantamento|com\s+grande\s+carisma|com\s+grande\s+magnetismo|com\s+grande\s+fascínio|com\s+grande\s+admiração|com\s+grande\s+reverência|com\s+grande\s+veneração|com\s+grande\s+estima|com\s+grande\s+consideração|com\s+grande\s+deferência|com\s+grande\s+honra|com\s+bastante\s+sutileza|com\s+bastante\s+elegância|com\s+bastante\s+distinção|com\s+bastante\s+sofisticação|com\s+bastante\s+refinamento|com\s+bastante\s+polidez|com\s+bastante\s+urbanidade|com\s+bastante\s+civilidade|com\s+bastante\s+graciosidade|com\s+bastante\s+encantamento|com\s+bastante\s+carisma|com\s+bastante\s+magnetismo|com\s+bastante\s+fascínio|com\s+bastante\s+admiração|com\s+bastante\s+reverência|com\s+bastante\s+veneração|com\s+bastante\s+estima|com\s+bastante\s+consideração|com\s+bastante\s+deferência|com\s+bastante\s+honra|com\s+toda\s+a\s+sutileza|com\s+toda\s+a\s+elegância|com\s+toda\s+a\s+distinção|com\s+toda\s+a\s+sofisticação|com\s+todo\s+o\s+refinamento|com\s+toda\s+a\s+polidez|com\s+toda\s+a\s+urbanidade|com\s+toda\s+a\s+civilidade|com\s+toda\s+a\s+graciosidade|com\s+todo\s+o\s+encantamento|com\s+todo\s+o\s+carisma|com\s+todo\s+o\s+magnetismo|com\s+todo\s+o\s+fascínio|com\s+toda\s+a\s+admiração|com\s+toda\s+a\s+reverência|com\s+toda\s+a\s+veneração|com\s+toda\s+a\s+estima|com\s+toda\s+a\s+consideração|com\s+toda\s+a\s+deferência|com\s+toda\s+a\s+honra|de\s+coração\s+firme|de\s+sorriso\s+sereno|com\s+o\s+coração\s+firme|de\s+alma\s+firme|de\s+olhos\s+tranquilos|de\s+ouvidos\s+firmes|de\s+olhos\s+vivos|de\s+ouvidos\s+ligados|com\s+a\s+mente\s+focada|com\s+o\s+espírito\s+aberto|sem\s+receio\s+algum|sem\s+temor\s+algum|com\s+toda\s+a\s+disposição|com\s+muita\s+disposição|com\s+bastante\s+dedicação|com\s+grande\s+cuidado|de\s+forma\s+dedicada|de\s+maneira\s+dedicada|de\s+forma\s+cuidadosa|com\s+a\s+alma\s+serena|de\s+coração\s+disposto|de\s+sorriso\s+leve|com\s+o\s+coração\s+sereno|de\s+alma\s+serena|de\s+olhos\s+serenos|de\s+portas\s+abertas|de\s+coração\s+leve|de\s+alma\s+leve|com\s+a\s+cabeça\s+fria|com\s+o\s+coração\s+tranquilo|sem\s+pressa\s+nenhuma|sem\s+nenhuma\s+pressa|sob\s+hipótese\s+alguma|de\s+maneira\s+alguma|com\s+toda\s+a\s+atenção|com\s+muita\s+atenção|com\s+bastante\s+cuidado|com\s+todo\s+o\s+empenho|com\s+grande\s+empenho|de\s+forma\s+tranquila|de\s+forma\s+responsável|de\s+forma\s+comprometida|de\s+forma\s+aplicada|de\s+forma\s+primorosa|de\s+forma\s+esmerada|de\s+forma\s+minuciosa|de\s+maneira\s+tranquila|de\s+maneira\s+responsável|de\s+maneira\s+comprometida|de\s+maneira\s+aplicada|de\s+maneira\s+primorosa|de\s+maneira\s+esmerada|de\s+maneira\s+minuciosa|de\s+forma\s+calma|com\s+espírito\s+leve|de\s+peito\s+leve|de\s+braços\s+cruzados|de\s+olhos\s+bem\s+abertos|de\s+ouvidos\s+bem\s+abertos|com\s+a\s+mente\s+aberta|com\s+a\s+mente\s+tranquila|com\s+o\s+espírito\s+tranquilo|sem\s+pressa\s+alguma|sem\s+nenhuma\s+dúvida|com\s+toda\s+a\s+paciência|com\s+muita\s+paciência|com\s+bastante\s+atenção|com\s+todo\s+o\s+zelo|de\s+maneira\s+zelosa|com\s+muito\s+zelo|de\s+forma\s+zelosa|de\s+maneira\s+afincada|de\s+maneira\s+devotada|de\s+maneira\s+fervorosa|de\s+maneira\s+entusiasmada|de\s+maneira\s+animada|de\s+maneira\s+vigorosa|de\s+maneira\s+aguerrida|de\s+maneira\s+brava|de\s+maneira\s+corajosa|de\s+maneira\s+ousada|de\s+maneira\s+audaciosa|de\s+maneira\s+intrépida|de\s+maneira\s+destemida|de\s+maneira\s+firme|de\s+maneira\s+constante|de\s+maneira\s+perseverante|de\s+maneira\s+tenaz|de\s+maneira\s+resoluta|com\s+muito\s+afinco|com\s+muita\s+devoção|com\s+muito\s+fervor|com\s+muito\s+entusiasmo|com\s+muito\s+ânimo|com\s+muito\s+vigor|com\s+muita\s+garra|com\s+muita\s+bravura|com\s+muita\s+coragem|com\s+muita\s+ousadia|com\s+muita\s+audácia|com\s+muita\s+intrepidez|com\s+muito\s+destemor|com\s+muita\s+firmeza|com\s+muita\s+constância|com\s+muita\s+perseverança|com\s+muita\s+tenacidade|com\s+muita\s+resolução|de\s+forma\s+afincada|de\s+forma\s+devotada|de\s+forma\s+fervorosa|de\s+forma\s+entusiasmada|de\s+forma\s+animada|de\s+forma\s+vigorosa|de\s+forma\s+aguerrida|de\s+forma\s+brava|de\s+forma\s+corajosa|de\s+forma\s+ousada|de\s+forma\s+audaciosa|de\s+forma\s+intrépida|de\s+forma\s+destemida|com\s+grande\s+afinco|com\s+grande\s+devoção|com\s+grande\s+fervor|com\s+grande\s+entusiasmo|com\s+grande\s+ânimo|com\s+grande\s+vigor|com\s+grande\s+garra|com\s+grande\s+bravura|com\s+grande\s+coragem|com\s+grande\s+ousadia|com\s+grande\s+audácia|com\s+grande\s+intrepidez|com\s+grande\s+destemor|com\s+grande\s+firmeza|com\s+grande\s+constância|com\s+grande\s+perseverança|com\s+grande\s+tenacidade|com\s+grande\s+resolução|com\s+bastante\s+afinco|com\s+bastante\s+devoção|com\s+bastante\s+fervor|com\s+bastante\s+entusiasmo|com\s+bastante\s+ânimo|com\s+bastante\s+vigor|com\s+bastante\s+garra|com\s+bastante\s+bravura|com\s+bastante\s+coragem|com\s+bastante\s+ousadia|com\s+bastante\s+audácia|com\s+bastante\s+intrepidez|com\s+bastante\s+destemor|com\s+bastante\s+firmeza|com\s+bastante\s+constância|com\s+bastante\s+perseverança|com\s+bastante\s+tenacidade|com\s+bastante\s+resolução|com\s+todo\s+o\s+afinco|com\s+toda\s+a\s+devoção|com\s+todo\s+o\s+fervor|com\s+todo\s+o\s+entusiasmo|com\s+todo\s+o\s+ânimo|com\s+todo\s+o\s+vigor|com\s+toda\s+a\s+garra|com\s+toda\s+a\s+bravura|com\s+toda\s+a\s+coragem|com\s+toda\s+a\s+ousadia|com\s+toda\s+a\s+audácia|com\s+toda\s+a\s+intrepidez|com\s+todo\s+o\s+destemor|com\s+toda\s+a\s+firmeza|com\s+toda\s+a\s+constância|com\s+toda\s+a\s+perseverança|com\s+toda\s+a\s+tenacidade|com\s+toda\s+a\s+resolução|com\s+grande\s+zelo|de\s+forma\s+serena|com\s+o\s+coração\s+aberto|com\s+os\s+braços\s+abertos|com\s+muita\s+calma|com\s+bastante\s+calma|de\s+espírito\s+leve|sem\s+medo\s+nenhum|com\s+toda\s+a\s+confiança|com\s+muita\s+confiança|de\s+forma\s+confiante|com\s+toda\s+a\s+serenidade|de\s+boa\s+vontade|sem\s+medo\s+algum|com\s+muita\s+serenidade|de\s+maneira\s+leve|com\s+boa\s+vontade|com\s+muito\s+carinho|de\s+forma\s+carinhosa|com\s+toda\s+a\s+gentileza|de\s+forma\s+gentil|com\s+muita\s+gentileza|de\s+maneira\s+gentil|com\s+bastante\s+serenidade|com\s+bastante\s+carinho|de\s+maneira\s+carinhosa|com\s+muita\s+leveza|com\s+bastante\s+gentileza|com\s+muita\s+delicadeza|de\s+maneira\s+delicada|com\s+bastante\s+leveza|com\s+muita\s+ternura|de\s+maneira\s+terna|com\s+bastante\s+delicadeza|de\s+forma\s+delicada|com\s+bastante\s+ternura|de\s+forma\s+terna|com\s+muita\s+doçura|de\s+maneira\s+doce|com\s+bastante\s+doçura|de\s+forma\s+doce|com\s+muito\s+afeto|de\s+maneira\s+afetuosa|com\s+bastante\s+afeto|de\s+forma\s+afetuosa|com\s+todo\s+o\s+afeto|com\s+toda\s+a\s+doçura|com\s+grande\s+afeto|de\s+forma\s+afetiva|de\s+maneira\s+afetiva|com\s+grande\s+doçura|com\s+toda\s+a\s+ternura|com\s+grande\s+ternura|de\s+maneira\s+amorosa|com\s+muito\s+amor|de\s+forma\s+amorosa|com\s+grande\s+carinho|com\s+todo\s+o\s+amor|com\s+bastante\s+amor|com\s+grande\s+amor|com\s+toda\s+a\s+afeição|com\s+grande\s+afeição|com\s+muito\s+apreço|com\s+grande\s+apreço|de\s+maneira\s+calorosa|com\s+bastante\s+afeição|com\s+todo\s+o\s+apreço|com\s+bastante\s+apreço|de\s+forma\s+calorosa|de\s+maneira\s+acolhedora|com\s+muito\s+acolhimento|de\s+forma\s+acolhedora|com\s+grande\s+acolhimento|com\s+bastante\s+acolhimento|com\s+todo\s+o\s+acolhimento|de\s+maneira\s+receptiva|com\s+muita\s+receptividade|de\s+forma\s+receptiva|com\s+grande\s+receptividade|com\s+bastante\s+receptividade|com\s+toda\s+a\s+receptividade|de\s+maneira\s+hospitaleira|com\s+muita\s+hospitalidade|de\s+forma\s+hospitaleira|com\s+grande\s+hospitalidade|com\s+bastante\s+hospitalidade|com\s+toda\s+a\s+hospitalidade|de\s+maneira\s+cordial|com\s+muita\s+cordialidade|de\s+forma\s+cordial|com\s+grande\s+cordialidade|com\s+bastante\s+cordialidade|com\s+toda\s+a\s+cordialidade|de\s+maneira\s+amável|com\s+muita\s+amabilidade|de\s+forma\s+amável|com\s+grande\s+amabilidade|com\s+bastante\s+amabilidade|com\s+toda\s+a\s+amabilidade|de\s+maneira\s+simpática|de\s+maneira\s+afável|de\s+maneira\s+amigável|de\s+maneira\s+cortês|de\s+maneira\s+educada|de\s+maneira\s+generosa|de\s+maneira\s+bondosa|de\s+maneira\s+benevolente|de\s+maneira\s+altruísta|de\s+maneira\s+solidária|com\s+muita\s+simpatia|com\s+muita\s+afabilidade|com\s+muita\s+amigabilidade|com\s+muita\s+cortesia|com\s+muita\s+educação|com\s+muita\s+generosidade|com\s+muita\s+bondade|com\s+muita\s+benevolência|com\s+muito\s+altruísmo|com\s+muita\s+solidariedade|de\s+forma\s+simpática|de\s+forma\s+afável|de\s+forma\s+amigável|de\s+forma\s+cortês|de\s+forma\s+educada|de\s+forma\s+generosa|de\s+forma\s+bondosa|de\s+forma\s+benevolente|de\s+forma\s+altruísta|de\s+forma\s+solidária|com\s+grande\s+simpatia|com\s+grande\s+afabilidade|com\s+grande\s+amigabilidade|com\s+grande\s+cortesia|com\s+grande\s+educação|com\s+grande\s+generosidade|com\s+grande\s+bondade|com\s+grande\s+benevolência|com\s+grande\s+altruísmo|com\s+grande\s+solidariedade|com\s+bastante\s+simpatia|com\s+bastante\s+afabilidade|com\s+bastante\s+amigabilidade|com\s+bastante\s+cortesia|com\s+bastante\s+educação|com\s+bastante\s+generosidade|com\s+bastante\s+bondade|com\s+bastante\s+benevolência|com\s+bastante\s+altruísmo|com\s+bastante\s+solidariedade|com\s+toda\s+a\s+simpatia|com\s+toda\s+a\s+afabilidade|com\s+toda\s+a\s+amigabilidade|com\s+toda\s+a\s+cortesia|com\s+toda\s+a\s+educação|com\s+toda\s+a\s+generosidade|com\s+toda\s+a\s+bondade|com\s+toda\s+a\s+benevolência|com\s+todo\s+o\s+altruísmo|com\s+toda\s+a\s+solidariedade|de\s+maneira\s+prestativa|de\s+maneira\s+solícita|com\s+muita\s+prestatividade|com\s+muita\s+solicitude|de\s+forma\s+prestativa|de\s+forma\s+solícita|com\s+grande\s+prestatividade|com\s+grande\s+solicitude|com\s+bastante\s+prestatividade|com\s+bastante\s+solicitude|com\s+toda\s+a\s+prestatividade|com\s+toda\s+a\s+solicitude|de\s+maneira\s+diligente|com\s+muita\s+diligência|de\s+forma\s+diligente|com\s+grande\s+diligência|com\s+bastante\s+diligência|com\s+toda\s+a\s+diligência|de\s+maneira\s+caprichosa|de\s+maneira\s+organizada|de\s+maneira\s+pontual|de\s+maneira\s+metódica|de\s+maneira\s+rigorosa|de\s+maneira\s+criteriosa|de\s+maneira\s+cautelosa|de\s+maneira\s+prudente|de\s+maneira\s+sensata|de\s+maneira\s+equilibrada|de\s+maneira\s+ponderada|com\s+muito\s+capricho|com\s+muita\s+organização|com\s+muita\s+pontualidade|com\s+muito\s+método|com\s+muito\s+rigor|com\s+muito\s+critério|com\s+muita\s+cautela|com\s+muita\s+prudência|com\s+muita\s+sensatez|com\s+muito\s+equilíbrio|com\s+muita\s+ponderação|com\s+muita\s+tranquilidade|com\s+muita\s+responsabilidade|com\s+muito\s+compromisso|com\s+muita\s+aplicação|com\s+muito\s+primor|com\s+muito\s+esmero|com\s+muita\s+minúcia|de\s+forma\s+caprichosa|de\s+forma\s+organizada|de\s+forma\s+pontual|de\s+forma\s+metódica|de\s+forma\s+rigorosa|de\s+forma\s+criteriosa|de\s+forma\s+cautelosa|de\s+forma\s+prudente|de\s+forma\s+sensata|de\s+forma\s+equilibrada|de\s+forma\s+ponderada|com\s+grande\s+capricho|com\s+grande\s+organização|com\s+grande\s+pontualidade|com\s+grande\s+método|com\s+grande\s+rigor|com\s+grande\s+critério|com\s+grande\s+cautela|com\s+grande\s+prudência|com\s+grande\s+sensatez|com\s+grande\s+equilíbrio|com\s+grande\s+ponderação|com\s+grande\s+tranquilidade|com\s+grande\s+responsabilidade|com\s+grande\s+compromisso|com\s+grande\s+aplicação|com\s+grande\s+primor|com\s+grande\s+esmero|com\s+grande\s+minúcia|com\s+bastante\s+capricho|com\s+bastante\s+organização|com\s+bastante\s+pontualidade|com\s+bastante\s+método|com\s+bastante\s+rigor|com\s+bastante\s+critério|com\s+bastante\s+cautela|com\s+bastante\s+prudência|com\s+bastante\s+sensatez|com\s+bastante\s+equilíbrio|com\s+bastante\s+ponderação|com\s+bastante\s+tranquilidade|com\s+bastante\s+responsabilidade|com\s+bastante\s+compromisso|com\s+bastante\s+aplicação|com\s+bastante\s+primor|com\s+bastante\s+esmero|com\s+bastante\s+minúcia|com\s+todo\s+o\s+capricho|com\s+toda\s+a\s+organização|com\s+toda\s+a\s+pontualidade|com\s+todo\s+o\s+método|com\s+todo\s+o\s+rigor|com\s+todo\s+o\s+critério|com\s+toda\s+a\s+cautela|com\s+toda\s+a\s+prudência|com\s+toda\s+a\s+sensatez|com\s+todo\s+o\s+equilíbrio|com\s+toda\s+a\s+ponderação|com\s+toda\s+a\s+tranquilidade|com\s+toda\s+a\s+responsabilidade|com\s+todo\s+o\s+compromisso|com\s+toda\s+a\s+aplicação|com\s+todo\s+o\s+primor|com\s+todo\s+o\s+esmero|com\s+toda\s+a\s+minúcia|de\s+maneira\s+detalhada|com\s+muito\s+detalhe|de\s+forma\s+detalhada|com\s+grande\s+detalhe|com\s+bastante\s+detalhe|com\s+todo\s+o\s+detalhe|de\s+maneira\s+serena|de\s+forma\s+leve|de\s+peito\s+tranquilo|com\s+a\s+alma\s+leve|de\s+coração\s+tranquilo|de\s+olhos\s+atentos|de\s+ouvidos\s+atentos|com\s+a\s+mente\s+serena|com\s+o\s+espírito\s+sereno|sem\s+qualquer\s+pressa|sem\s+qualquer\s+dúvida|com\s+toda\s+a\s+dedicação|com\s+muita\s+dedicação|com\s+bastante\s+zelo|com\s+grande\s+dedicação|de\s+forma\s+paciente|de\s+maneira\s+paciente|de\s+forma\s+atenta|de\s+peito\s+sereno|com\s+a\s+alma\s+tranquila|de\s+coração\s+sereno|de\s+sorriso\s+aberto|com\s+o\s+coração\s+leve|de\s+alma\s+tranquila|em\s+boa\s+hora|na\s+hora\s+exata|no\s+momento\s+exato|em\s+momento\s+oportuno|custe\s+o\s+que\s+custar|por\s+bem\s+ou\s+por\s+mal|de\s+uma\s+forma\s+ou\s+de\s+outra|querendo\s+ou\s+não|gostando\s+ou\s+não|de\s+bom\s+humor|de\s+mau\s+humor|em\s+alto\s+e\s+bom\s+som|a\s+plenos\s+pulmões|de\s+peito\s+aberto|de\s+coração\s+aberto|com\s+toda\s+a\s+calma|com\s+calma|com\s+paciência|com\s+cuidado|de\s+mãos\s+dadas|de\s+braços\s+abertos|de\s+cabeça\s+erguida|de\s+olhos\s+fechados|com\s+todo\s+o\s+respeito|com\s+toda\s+a\s+certeza|com\s+todo\s+o\s+carinho|com\s+todo\s+o\s+cuidado|a\s+passos\s+largos|em\s+ritmo\s+acelerado|sem\s+sombra\s+de\s+dúvida|sem\s+medo\s+de\s+errar|por\s+via\s+de\s+regra|em\s+linhas\s+gerais|de\s+um\s+modo\s+geral|a\s+bem\s+da\s+verdade|em\s+última\s+análise|ao\s+pé\s+da\s+letra|com\s+os\s+pés\s+no\s+chão|de\s+vez\s+em\s+quando|daqui\s+a\s+pouco|o\s+quanto\s+antes|de\s+novo|em\s+breve|sem\s+dúvida|com\s+certeza|mais\s+tarde|de\s+imediato|por\s+enquanto|às\s+vezes|em\s+seguida|de\s+repente|por\s+acaso|sem\s+falta|com\s+urgência|de\s+pressa|pela\s+manhã|pela\s+tarde|à\s+noite|logo\s+mais|a\s+qualquer\s+momento|a\s+todo\s+momento|a\s+qualquer\s+hora|em\s+algum\s+momento|em\s+outro\s+momento|em\s+pouco\s+tempo|dentro\s+em\s+pouco|em\s+instantes|por\s+ora|por\s+agora|neste\s+momento|nesse\s+momento|ao\s+mesmo\s+tempo|de\s+tempos\s+em\s+tempos|de\s+quando\s+em\s+quando|de\s+hora\s+em\s+hora|a\s+qualquer\s+instante|de\s+qualquer\s+forma|de\s+qualquer\s+jeito|por\s+via\s+das\s+dúvidas|antes\s+de\s+mais\s+nada|de\s+uma\s+vez|desde\s+já|a\s+partir\s+de\s+agora|daqui\s+em\s+diante|de\s+agora\s+em\s+diante|de\s+hoje\s+em\s+diante|em\s+primeiro\s+lugar|em\s+segundo\s+lugar|por\s+fim|ao\s+final|no\s+final|a\s+seguir|de\s+propósito|sem\s+querer|por\s+engano|em\s+silêncio|em\s+voz\s+alta|em\s+voz\s+baixa|de\s+bom\s+grado|a\s+contragosto|em\s+geral|em\s+particular|em\s+especial|de\s+qualquer\s+maneira|de\s+qualquer\s+modo|em\s+todo\s+caso|de\s+todo\s+modo|de\s+antemão|com\s+antecedência|em\s+cima\s+da\s+hora|de\s+última\s+hora|sem\s+demora|de\s+pronto|a\s+tempo|de\s+manhã|de\s+tarde|de\s+noite|de\s+madrugada|ao\s+amanhecer|ao\s+entardecer|ao\s+anoitecer|aos\s+poucos|pouco\s+a\s+pouco|passo\s+a\s+passo|mais\s+uma\s+vez|outra\s+vez|de\s+uma\s+só\s+vez|de\s+vez|a\s+sério|de\s+verdade|para\s+valer|por\s+descuido|por\s+distração|a\s+todo\s+custo|por\s+completo|por\s+inteiro|em\s+definitivo|a\s+longo\s+prazo|a\s+curto\s+prazo|a\s+médio\s+prazo|em\s+contrapartida|em\s+compensação|ao\s+contrário|a\s+princípio|em\s+princípio|a\s+rigor|em\s+tese|na\s+prática|no\s+fundo|por\s+sorte|por\s+azar|por\s+pouco|em\s+excesso|em\s+demasia|à\s+vontade|a\s+pedido|no\s+dia\s+seguinte|ao\s+cair\s+da\s+noite|de\s+toda\s+sorte|a\s+toda\s+hora|a\s+todo\s+instante|a\s+qualquer\s+custo|a\s+qualquer\s+preço|a\s+qualquer\s+tempo|em\s+qualquer\s+caso|em\s+hipótese\s+alguma|de\s+forma\s+alguma|de\s+jeito\s+nenhum|na\s+hora\s+certa|no\s+momento\s+certo|em\s+tempo\s+hábil|a\s+todo\s+vapor|a\s+toda\s+velocidade|fora\s+de\s+hora|a\s+seu\s+tempo|no\s+devido\s+tempo|ao\s+longo\s+do\s+tempo|dia\s+após\s+dia|dia\s+a\s+dia|hora\s+após\s+hora|de\s+dia\s+em\s+dia|de\s+mês\s+em\s+mês|vez\s+por\s+outra|uma\s+vez\s+ou\s+outra|muitas\s+vezes|em\s+tempo\s+real|a\s+qualquer\s+minuto|de\s+hora\s+marcada|em\s+cima\s+do\s+lance|de\s+última\s+hora|a\s+todo\s+tempo|o\s+tempo\s+todo|em\s+qualquer\s+momento|de\s+instante\s+em\s+instante|de\s+minuto\s+em\s+minuto|de\s+segundo\s+em\s+segundo|em\s+questão\s+de\s+minutos|em\s+questão\s+de\s+segundos|num\s+piscar\s+de\s+olhos|de\s+súbito|de\s+chofre|de\s+improviso|de\s+surpresa|sem\s+aviso|de\s+caso\s+pensado|lado\s+a\s+lado|cara\s+a\s+cara|frente\s+a\s+frente|em\s+conjunto|em\s+parceria|de\s+perto|[a-zà-öø-ÿ]+mente)\s+){0,2}(?:ligar|chamar|perguntar|avisar|informar))(\s+(?:para|pra)\s+(?:a\s+|o\s+)?)(clara|rosa|vitória|vitoria|esperança|esperanca|marco)(?=\s+(?:(?:ontem|hoje|agora|cedo|depois|sobre|com|e|que|para|pra|por|no|na|durante)\b|amanhã(?![a-zà-öø-ÿ]))|[,.;!?]|\s*$)/gi,
    (_trecho, verbo: string, meio: string) => `${verbo}${meio}[nome removido]`,
  );
  out = out.replace(
    /\b(perguntei|perguntou|perguntarei|perguntará|perguntarão|perguntando|perguntaram|procurei|procurou|procuraram|procurarei|procurará|procurarão|procurando|perguntamos|procuramos|perguntaria|perguntaríamos|perguntariam|procuraria|procuraríamos|procurariam|(?:vou|vai|vamos|vão|irei|irá|iremos|irão|iria|iríamos|iriam)\s+(?:(?:já|logo|ainda|também|só|apenas|agora|hoje|amanhã|depois|cedo|sempre|nunca|talvez|mesmo|sim|antes|ontem|anteontem|tarde|aqui|ali|lá|aí|cá|perto|longe|dentro|fora|adiante|atrás|assim|então|enfim|bem|muito|pouco|bastante|demais|quase|somente|inclusive|sobretudo|depressa|devagar|direto|quiçá|porventura|jamais|acaso|tampouco|sequer|aliás|ademais|outrossim|afinal|outrora|melhor|mais|menos|mal|pior|tanto|quanto|tão|quão|oxalá|todavia|contudo|entretanto|porém|portanto|pois|mormente|acolá|além|aquém|acima|abaixo|diante|defronte|detrás|algures|alhures|nenhures|deveras|assaz|mui|sobremaneira|sobremodo|debalde|decerto|não|nem|muitíssimo|pouquíssimo|cedíssimo|tardíssimo|destarte|dessarte|antanho|agorinha|cedinho|devagarinho|rapidinho|pertinho|rapidíssimo|pertíssimo|longíssimo|junto|online|breve|súbito|embora|afora|rápido|manso|quieto|sozinho|presencial|remoto|virtual|digital|híbrido|síncrono|assíncrono|lento|calmo|tranquilo|atento|discreto|sereno|alegre|focado|concentrado|motivado|animado|confiante|seguro|firme|gentil|cordial|disposto|decidido|empenhado|dedicado|comprometido|entusiasmado|preparado|interessado|empolgado|orgulhoso|agradecido|pontual|assíduo|aplicado|esforçado|caprichoso|zeloso|cuidadoso|atencioso|prestativo|solícito|diligente|metódico|organizado|proativo|colaborativo|participativo|receptivo|acolhedor|respeitoso|educado|prestável|comunicativo|tolerante|flexível|adaptável|resiliente|perseverante|determinado|corajoso|otimista|esperançoso|generoso|solidário|leal|fiel|honesto|íntegro|sincero|transparente|empático|compreensivo|diplomático|equilibrado|sensato|contagiante|inspirador|motivador|encorajador|incentivador|estimulante|revigorante|edificante|cativante|envolvente|fascinante|de\s+olhos\s+firmes|de\s+ouvidos\s+abertos|com\s+a\s+mente\s+leve|com\s+o\s+espírito\s+leve|sem\s+receio\s+nenhum|sem\s+temor\s+nenhum|com\s+toda\s+a\s+energia|com\s+muita\s+energia|com\s+bastante\s+energia|com\s+grande\s+energia|de\s+forma\s+enérgica|de\s+maneira\s+enérgica|de\s+forma\s+firme|de\s+forma\s+constante|de\s+forma\s+perseverante|de\s+forma\s+tenaz|de\s+forma\s+resoluta|de\s+maneira\s+determinada|com\s+muita\s+determinação|de\s+forma\s+determinada|com\s+grande\s+determinação|com\s+bastante\s+determinação|com\s+toda\s+a\s+determinação|de\s+maneira\s+empenhada|com\s+muito\s+empenho|de\s+forma\s+empenhada|com\s+bastante\s+empenho|de\s+maneira\s+esforçada|com\s+muito\s+esforço|de\s+forma\s+esforçada|com\s+grande\s+esforço|com\s+bastante\s+esforço|com\s+todo\s+o\s+esforço|de\s+maneira\s+apurada|com\s+muito\s+apuro|de\s+forma\s+apurada|com\s+grande\s+apuro|com\s+bastante\s+apuro|com\s+todo\s+o\s+apuro|de\s+maneira\s+requintada|com\s+muito\s+requinte|de\s+forma\s+requintada|com\s+grande\s+requinte|com\s+bastante\s+requinte|com\s+todo\s+o\s+requinte|de\s+maneira\s+fina|com\s+muita\s+fineza|de\s+forma\s+fina|com\s+grande\s+fineza|com\s+bastante\s+fineza|com\s+toda\s+a\s+fineza|de\s+maneira\s+sutil|de\s+maneira\s+elegante|de\s+maneira\s+distinta|de\s+maneira\s+sofisticada|de\s+maneira\s+refinada|de\s+maneira\s+polida|de\s+maneira\s+urbana|de\s+maneira\s+civilizada|de\s+maneira\s+graciosa|de\s+maneira\s+encantadora|de\s+maneira\s+carismática|de\s+maneira\s+magnética|de\s+maneira\s+fascinante|de\s+maneira\s+admirável|de\s+maneira\s+reverente|de\s+maneira\s+venerável|de\s+maneira\s+estimável|de\s+maneira\s+considerada|de\s+maneira\s+deferente|de\s+maneira\s+honrosa|com\s+muita\s+sutileza|com\s+muita\s+elegância|com\s+muita\s+distinção|com\s+muita\s+sofisticação|com\s+muito\s+refinamento|com\s+muita\s+polidez|com\s+muita\s+urbanidade|com\s+muita\s+civilidade|com\s+muita\s+graciosidade|com\s+muito\s+encantamento|com\s+muito\s+carisma|com\s+muito\s+magnetismo|com\s+muito\s+fascínio|com\s+muita\s+admiração|com\s+muita\s+reverência|com\s+muita\s+veneração|com\s+muita\s+estima|com\s+muita\s+consideração|com\s+muita\s+deferência|com\s+muita\s+honra|de\s+forma\s+sutil|de\s+forma\s+elegante|de\s+forma\s+distinta|de\s+forma\s+sofisticada|de\s+forma\s+refinada|de\s+forma\s+polida|de\s+forma\s+urbana|de\s+forma\s+civilizada|de\s+forma\s+graciosa|de\s+forma\s+encantadora|de\s+forma\s+carismática|de\s+forma\s+magnética|de\s+forma\s+fascinante|de\s+forma\s+admirável|de\s+forma\s+reverente|de\s+forma\s+venerável|de\s+forma\s+estimável|de\s+forma\s+considerada|de\s+forma\s+deferente|de\s+forma\s+honrosa|com\s+grande\s+sutileza|com\s+grande\s+elegância|com\s+grande\s+distinção|com\s+grande\s+sofisticação|com\s+grande\s+refinamento|com\s+grande\s+polidez|com\s+grande\s+urbanidade|com\s+grande\s+civilidade|com\s+grande\s+graciosidade|com\s+grande\s+encantamento|com\s+grande\s+carisma|com\s+grande\s+magnetismo|com\s+grande\s+fascínio|com\s+grande\s+admiração|com\s+grande\s+reverência|com\s+grande\s+veneração|com\s+grande\s+estima|com\s+grande\s+consideração|com\s+grande\s+deferência|com\s+grande\s+honra|com\s+bastante\s+sutileza|com\s+bastante\s+elegância|com\s+bastante\s+distinção|com\s+bastante\s+sofisticação|com\s+bastante\s+refinamento|com\s+bastante\s+polidez|com\s+bastante\s+urbanidade|com\s+bastante\s+civilidade|com\s+bastante\s+graciosidade|com\s+bastante\s+encantamento|com\s+bastante\s+carisma|com\s+bastante\s+magnetismo|com\s+bastante\s+fascínio|com\s+bastante\s+admiração|com\s+bastante\s+reverência|com\s+bastante\s+veneração|com\s+bastante\s+estima|com\s+bastante\s+consideração|com\s+bastante\s+deferência|com\s+bastante\s+honra|com\s+toda\s+a\s+sutileza|com\s+toda\s+a\s+elegância|com\s+toda\s+a\s+distinção|com\s+toda\s+a\s+sofisticação|com\s+todo\s+o\s+refinamento|com\s+toda\s+a\s+polidez|com\s+toda\s+a\s+urbanidade|com\s+toda\s+a\s+civilidade|com\s+toda\s+a\s+graciosidade|com\s+todo\s+o\s+encantamento|com\s+todo\s+o\s+carisma|com\s+todo\s+o\s+magnetismo|com\s+todo\s+o\s+fascínio|com\s+toda\s+a\s+admiração|com\s+toda\s+a\s+reverência|com\s+toda\s+a\s+veneração|com\s+toda\s+a\s+estima|com\s+toda\s+a\s+consideração|com\s+toda\s+a\s+deferência|com\s+toda\s+a\s+honra|de\s+coração\s+firme|de\s+sorriso\s+sereno|com\s+o\s+coração\s+firme|de\s+alma\s+firme|de\s+olhos\s+tranquilos|de\s+ouvidos\s+firmes|de\s+olhos\s+vivos|de\s+ouvidos\s+ligados|com\s+a\s+mente\s+focada|com\s+o\s+espírito\s+aberto|sem\s+receio\s+algum|sem\s+temor\s+algum|com\s+toda\s+a\s+disposição|com\s+muita\s+disposição|com\s+bastante\s+dedicação|com\s+grande\s+cuidado|de\s+forma\s+dedicada|de\s+maneira\s+dedicada|de\s+forma\s+cuidadosa|com\s+a\s+alma\s+serena|de\s+coração\s+disposto|de\s+sorriso\s+leve|com\s+o\s+coração\s+sereno|de\s+alma\s+serena|de\s+olhos\s+serenos|de\s+portas\s+abertas|de\s+coração\s+leve|de\s+alma\s+leve|com\s+a\s+cabeça\s+fria|com\s+o\s+coração\s+tranquilo|sem\s+pressa\s+nenhuma|sem\s+nenhuma\s+pressa|sob\s+hipótese\s+alguma|de\s+maneira\s+alguma|com\s+toda\s+a\s+atenção|com\s+muita\s+atenção|com\s+bastante\s+cuidado|com\s+todo\s+o\s+empenho|com\s+grande\s+empenho|de\s+forma\s+tranquila|de\s+forma\s+responsável|de\s+forma\s+comprometida|de\s+forma\s+aplicada|de\s+forma\s+primorosa|de\s+forma\s+esmerada|de\s+forma\s+minuciosa|de\s+maneira\s+tranquila|de\s+maneira\s+responsável|de\s+maneira\s+comprometida|de\s+maneira\s+aplicada|de\s+maneira\s+primorosa|de\s+maneira\s+esmerada|de\s+maneira\s+minuciosa|de\s+forma\s+calma|com\s+espírito\s+leve|de\s+peito\s+leve|de\s+braços\s+cruzados|de\s+olhos\s+bem\s+abertos|de\s+ouvidos\s+bem\s+abertos|com\s+a\s+mente\s+aberta|com\s+a\s+mente\s+tranquila|com\s+o\s+espírito\s+tranquilo|sem\s+pressa\s+alguma|sem\s+nenhuma\s+dúvida|com\s+toda\s+a\s+paciência|com\s+muita\s+paciência|com\s+bastante\s+atenção|com\s+todo\s+o\s+zelo|de\s+maneira\s+zelosa|com\s+muito\s+zelo|de\s+forma\s+zelosa|de\s+maneira\s+afincada|de\s+maneira\s+devotada|de\s+maneira\s+fervorosa|de\s+maneira\s+entusiasmada|de\s+maneira\s+animada|de\s+maneira\s+vigorosa|de\s+maneira\s+aguerrida|de\s+maneira\s+brava|de\s+maneira\s+corajosa|de\s+maneira\s+ousada|de\s+maneira\s+audaciosa|de\s+maneira\s+intrépida|de\s+maneira\s+destemida|de\s+maneira\s+firme|de\s+maneira\s+constante|de\s+maneira\s+perseverante|de\s+maneira\s+tenaz|de\s+maneira\s+resoluta|com\s+muito\s+afinco|com\s+muita\s+devoção|com\s+muito\s+fervor|com\s+muito\s+entusiasmo|com\s+muito\s+ânimo|com\s+muito\s+vigor|com\s+muita\s+garra|com\s+muita\s+bravura|com\s+muita\s+coragem|com\s+muita\s+ousadia|com\s+muita\s+audácia|com\s+muita\s+intrepidez|com\s+muito\s+destemor|com\s+muita\s+firmeza|com\s+muita\s+constância|com\s+muita\s+perseverança|com\s+muita\s+tenacidade|com\s+muita\s+resolução|de\s+forma\s+afincada|de\s+forma\s+devotada|de\s+forma\s+fervorosa|de\s+forma\s+entusiasmada|de\s+forma\s+animada|de\s+forma\s+vigorosa|de\s+forma\s+aguerrida|de\s+forma\s+brava|de\s+forma\s+corajosa|de\s+forma\s+ousada|de\s+forma\s+audaciosa|de\s+forma\s+intrépida|de\s+forma\s+destemida|com\s+grande\s+afinco|com\s+grande\s+devoção|com\s+grande\s+fervor|com\s+grande\s+entusiasmo|com\s+grande\s+ânimo|com\s+grande\s+vigor|com\s+grande\s+garra|com\s+grande\s+bravura|com\s+grande\s+coragem|com\s+grande\s+ousadia|com\s+grande\s+audácia|com\s+grande\s+intrepidez|com\s+grande\s+destemor|com\s+grande\s+firmeza|com\s+grande\s+constância|com\s+grande\s+perseverança|com\s+grande\s+tenacidade|com\s+grande\s+resolução|com\s+bastante\s+afinco|com\s+bastante\s+devoção|com\s+bastante\s+fervor|com\s+bastante\s+entusiasmo|com\s+bastante\s+ânimo|com\s+bastante\s+vigor|com\s+bastante\s+garra|com\s+bastante\s+bravura|com\s+bastante\s+coragem|com\s+bastante\s+ousadia|com\s+bastante\s+audácia|com\s+bastante\s+intrepidez|com\s+bastante\s+destemor|com\s+bastante\s+firmeza|com\s+bastante\s+constância|com\s+bastante\s+perseverança|com\s+bastante\s+tenacidade|com\s+bastante\s+resolução|com\s+todo\s+o\s+afinco|com\s+toda\s+a\s+devoção|com\s+todo\s+o\s+fervor|com\s+todo\s+o\s+entusiasmo|com\s+todo\s+o\s+ânimo|com\s+todo\s+o\s+vigor|com\s+toda\s+a\s+garra|com\s+toda\s+a\s+bravura|com\s+toda\s+a\s+coragem|com\s+toda\s+a\s+ousadia|com\s+toda\s+a\s+audácia|com\s+toda\s+a\s+intrepidez|com\s+todo\s+o\s+destemor|com\s+toda\s+a\s+firmeza|com\s+toda\s+a\s+constância|com\s+toda\s+a\s+perseverança|com\s+toda\s+a\s+tenacidade|com\s+toda\s+a\s+resolução|com\s+grande\s+zelo|de\s+forma\s+serena|com\s+o\s+coração\s+aberto|com\s+os\s+braços\s+abertos|com\s+muita\s+calma|com\s+bastante\s+calma|de\s+espírito\s+leve|sem\s+medo\s+nenhum|com\s+toda\s+a\s+confiança|com\s+muita\s+confiança|de\s+forma\s+confiante|com\s+toda\s+a\s+serenidade|de\s+boa\s+vontade|sem\s+medo\s+algum|com\s+muita\s+serenidade|de\s+maneira\s+leve|com\s+boa\s+vontade|com\s+muito\s+carinho|de\s+forma\s+carinhosa|com\s+toda\s+a\s+gentileza|de\s+forma\s+gentil|com\s+muita\s+gentileza|de\s+maneira\s+gentil|com\s+bastante\s+serenidade|com\s+bastante\s+carinho|de\s+maneira\s+carinhosa|com\s+muita\s+leveza|com\s+bastante\s+gentileza|com\s+muita\s+delicadeza|de\s+maneira\s+delicada|com\s+bastante\s+leveza|com\s+muita\s+ternura|de\s+maneira\s+terna|com\s+bastante\s+delicadeza|de\s+forma\s+delicada|com\s+bastante\s+ternura|de\s+forma\s+terna|com\s+muita\s+doçura|de\s+maneira\s+doce|com\s+bastante\s+doçura|de\s+forma\s+doce|com\s+muito\s+afeto|de\s+maneira\s+afetuosa|com\s+bastante\s+afeto|de\s+forma\s+afetuosa|com\s+todo\s+o\s+afeto|com\s+toda\s+a\s+doçura|com\s+grande\s+afeto|de\s+forma\s+afetiva|de\s+maneira\s+afetiva|com\s+grande\s+doçura|com\s+toda\s+a\s+ternura|com\s+grande\s+ternura|de\s+maneira\s+amorosa|com\s+muito\s+amor|de\s+forma\s+amorosa|com\s+grande\s+carinho|com\s+todo\s+o\s+amor|com\s+bastante\s+amor|com\s+grande\s+amor|com\s+toda\s+a\s+afeição|com\s+grande\s+afeição|com\s+muito\s+apreço|com\s+grande\s+apreço|de\s+maneira\s+calorosa|com\s+bastante\s+afeição|com\s+todo\s+o\s+apreço|com\s+bastante\s+apreço|de\s+forma\s+calorosa|de\s+maneira\s+acolhedora|com\s+muito\s+acolhimento|de\s+forma\s+acolhedora|com\s+grande\s+acolhimento|com\s+bastante\s+acolhimento|com\s+todo\s+o\s+acolhimento|de\s+maneira\s+receptiva|com\s+muita\s+receptividade|de\s+forma\s+receptiva|com\s+grande\s+receptividade|com\s+bastante\s+receptividade|com\s+toda\s+a\s+receptividade|de\s+maneira\s+hospitaleira|com\s+muita\s+hospitalidade|de\s+forma\s+hospitaleira|com\s+grande\s+hospitalidade|com\s+bastante\s+hospitalidade|com\s+toda\s+a\s+hospitalidade|de\s+maneira\s+cordial|com\s+muita\s+cordialidade|de\s+forma\s+cordial|com\s+grande\s+cordialidade|com\s+bastante\s+cordialidade|com\s+toda\s+a\s+cordialidade|de\s+maneira\s+amável|com\s+muita\s+amabilidade|de\s+forma\s+amável|com\s+grande\s+amabilidade|com\s+bastante\s+amabilidade|com\s+toda\s+a\s+amabilidade|de\s+maneira\s+simpática|de\s+maneira\s+afável|de\s+maneira\s+amigável|de\s+maneira\s+cortês|de\s+maneira\s+educada|de\s+maneira\s+generosa|de\s+maneira\s+bondosa|de\s+maneira\s+benevolente|de\s+maneira\s+altruísta|de\s+maneira\s+solidária|com\s+muita\s+simpatia|com\s+muita\s+afabilidade|com\s+muita\s+amigabilidade|com\s+muita\s+cortesia|com\s+muita\s+educação|com\s+muita\s+generosidade|com\s+muita\s+bondade|com\s+muita\s+benevolência|com\s+muito\s+altruísmo|com\s+muita\s+solidariedade|de\s+forma\s+simpática|de\s+forma\s+afável|de\s+forma\s+amigável|de\s+forma\s+cortês|de\s+forma\s+educada|de\s+forma\s+generosa|de\s+forma\s+bondosa|de\s+forma\s+benevolente|de\s+forma\s+altruísta|de\s+forma\s+solidária|com\s+grande\s+simpatia|com\s+grande\s+afabilidade|com\s+grande\s+amigabilidade|com\s+grande\s+cortesia|com\s+grande\s+educação|com\s+grande\s+generosidade|com\s+grande\s+bondade|com\s+grande\s+benevolência|com\s+grande\s+altruísmo|com\s+grande\s+solidariedade|com\s+bastante\s+simpatia|com\s+bastante\s+afabilidade|com\s+bastante\s+amigabilidade|com\s+bastante\s+cortesia|com\s+bastante\s+educação|com\s+bastante\s+generosidade|com\s+bastante\s+bondade|com\s+bastante\s+benevolência|com\s+bastante\s+altruísmo|com\s+bastante\s+solidariedade|com\s+toda\s+a\s+simpatia|com\s+toda\s+a\s+afabilidade|com\s+toda\s+a\s+amigabilidade|com\s+toda\s+a\s+cortesia|com\s+toda\s+a\s+educação|com\s+toda\s+a\s+generosidade|com\s+toda\s+a\s+bondade|com\s+toda\s+a\s+benevolência|com\s+todo\s+o\s+altruísmo|com\s+toda\s+a\s+solidariedade|de\s+maneira\s+prestativa|de\s+maneira\s+solícita|com\s+muita\s+prestatividade|com\s+muita\s+solicitude|de\s+forma\s+prestativa|de\s+forma\s+solícita|com\s+grande\s+prestatividade|com\s+grande\s+solicitude|com\s+bastante\s+prestatividade|com\s+bastante\s+solicitude|com\s+toda\s+a\s+prestatividade|com\s+toda\s+a\s+solicitude|de\s+maneira\s+diligente|com\s+muita\s+diligência|de\s+forma\s+diligente|com\s+grande\s+diligência|com\s+bastante\s+diligência|com\s+toda\s+a\s+diligência|de\s+maneira\s+caprichosa|de\s+maneira\s+organizada|de\s+maneira\s+pontual|de\s+maneira\s+metódica|de\s+maneira\s+rigorosa|de\s+maneira\s+criteriosa|de\s+maneira\s+cautelosa|de\s+maneira\s+prudente|de\s+maneira\s+sensata|de\s+maneira\s+equilibrada|de\s+maneira\s+ponderada|com\s+muito\s+capricho|com\s+muita\s+organização|com\s+muita\s+pontualidade|com\s+muito\s+método|com\s+muito\s+rigor|com\s+muito\s+critério|com\s+muita\s+cautela|com\s+muita\s+prudência|com\s+muita\s+sensatez|com\s+muito\s+equilíbrio|com\s+muita\s+ponderação|com\s+muita\s+tranquilidade|com\s+muita\s+responsabilidade|com\s+muito\s+compromisso|com\s+muita\s+aplicação|com\s+muito\s+primor|com\s+muito\s+esmero|com\s+muita\s+minúcia|de\s+forma\s+caprichosa|de\s+forma\s+organizada|de\s+forma\s+pontual|de\s+forma\s+metódica|de\s+forma\s+rigorosa|de\s+forma\s+criteriosa|de\s+forma\s+cautelosa|de\s+forma\s+prudente|de\s+forma\s+sensata|de\s+forma\s+equilibrada|de\s+forma\s+ponderada|com\s+grande\s+capricho|com\s+grande\s+organização|com\s+grande\s+pontualidade|com\s+grande\s+método|com\s+grande\s+rigor|com\s+grande\s+critério|com\s+grande\s+cautela|com\s+grande\s+prudência|com\s+grande\s+sensatez|com\s+grande\s+equilíbrio|com\s+grande\s+ponderação|com\s+grande\s+tranquilidade|com\s+grande\s+responsabilidade|com\s+grande\s+compromisso|com\s+grande\s+aplicação|com\s+grande\s+primor|com\s+grande\s+esmero|com\s+grande\s+minúcia|com\s+bastante\s+capricho|com\s+bastante\s+organização|com\s+bastante\s+pontualidade|com\s+bastante\s+método|com\s+bastante\s+rigor|com\s+bastante\s+critério|com\s+bastante\s+cautela|com\s+bastante\s+prudência|com\s+bastante\s+sensatez|com\s+bastante\s+equilíbrio|com\s+bastante\s+ponderação|com\s+bastante\s+tranquilidade|com\s+bastante\s+responsabilidade|com\s+bastante\s+compromisso|com\s+bastante\s+aplicação|com\s+bastante\s+primor|com\s+bastante\s+esmero|com\s+bastante\s+minúcia|com\s+todo\s+o\s+capricho|com\s+toda\s+a\s+organização|com\s+toda\s+a\s+pontualidade|com\s+todo\s+o\s+método|com\s+todo\s+o\s+rigor|com\s+todo\s+o\s+critério|com\s+toda\s+a\s+cautela|com\s+toda\s+a\s+prudência|com\s+toda\s+a\s+sensatez|com\s+todo\s+o\s+equilíbrio|com\s+toda\s+a\s+ponderação|com\s+toda\s+a\s+tranquilidade|com\s+toda\s+a\s+responsabilidade|com\s+todo\s+o\s+compromisso|com\s+toda\s+a\s+aplicação|com\s+todo\s+o\s+primor|com\s+todo\s+o\s+esmero|com\s+toda\s+a\s+minúcia|de\s+maneira\s+detalhada|com\s+muito\s+detalhe|de\s+forma\s+detalhada|com\s+grande\s+detalhe|com\s+bastante\s+detalhe|com\s+todo\s+o\s+detalhe|de\s+maneira\s+serena|de\s+forma\s+leve|de\s+peito\s+tranquilo|com\s+a\s+alma\s+leve|de\s+coração\s+tranquilo|de\s+olhos\s+atentos|de\s+ouvidos\s+atentos|com\s+a\s+mente\s+serena|com\s+o\s+espírito\s+sereno|sem\s+qualquer\s+pressa|sem\s+qualquer\s+dúvida|com\s+toda\s+a\s+dedicação|com\s+muita\s+dedicação|com\s+bastante\s+zelo|com\s+grande\s+dedicação|de\s+forma\s+paciente|de\s+maneira\s+paciente|de\s+forma\s+atenta|de\s+peito\s+sereno|com\s+a\s+alma\s+tranquila|de\s+coração\s+sereno|de\s+sorriso\s+aberto|com\s+o\s+coração\s+leve|de\s+alma\s+tranquila|em\s+boa\s+hora|na\s+hora\s+exata|no\s+momento\s+exato|em\s+momento\s+oportuno|custe\s+o\s+que\s+custar|por\s+bem\s+ou\s+por\s+mal|de\s+uma\s+forma\s+ou\s+de\s+outra|querendo\s+ou\s+não|gostando\s+ou\s+não|de\s+bom\s+humor|de\s+mau\s+humor|em\s+alto\s+e\s+bom\s+som|a\s+plenos\s+pulmões|de\s+peito\s+aberto|de\s+coração\s+aberto|com\s+toda\s+a\s+calma|com\s+calma|com\s+paciência|com\s+cuidado|de\s+mãos\s+dadas|de\s+braços\s+abertos|de\s+cabeça\s+erguida|de\s+olhos\s+fechados|com\s+todo\s+o\s+respeito|com\s+toda\s+a\s+certeza|com\s+todo\s+o\s+carinho|com\s+todo\s+o\s+cuidado|a\s+passos\s+largos|em\s+ritmo\s+acelerado|sem\s+sombra\s+de\s+dúvida|sem\s+medo\s+de\s+errar|por\s+via\s+de\s+regra|em\s+linhas\s+gerais|de\s+um\s+modo\s+geral|a\s+bem\s+da\s+verdade|em\s+última\s+análise|ao\s+pé\s+da\s+letra|com\s+os\s+pés\s+no\s+chão|de\s+vez\s+em\s+quando|daqui\s+a\s+pouco|o\s+quanto\s+antes|de\s+novo|em\s+breve|sem\s+dúvida|com\s+certeza|mais\s+tarde|de\s+imediato|por\s+enquanto|às\s+vezes|em\s+seguida|de\s+repente|por\s+acaso|sem\s+falta|com\s+urgência|de\s+pressa|pela\s+manhã|pela\s+tarde|à\s+noite|logo\s+mais|a\s+qualquer\s+momento|a\s+todo\s+momento|a\s+qualquer\s+hora|em\s+algum\s+momento|em\s+outro\s+momento|em\s+pouco\s+tempo|dentro\s+em\s+pouco|em\s+instantes|por\s+ora|por\s+agora|neste\s+momento|nesse\s+momento|ao\s+mesmo\s+tempo|de\s+tempos\s+em\s+tempos|de\s+quando\s+em\s+quando|de\s+hora\s+em\s+hora|a\s+qualquer\s+instante|de\s+qualquer\s+forma|de\s+qualquer\s+jeito|por\s+via\s+das\s+dúvidas|antes\s+de\s+mais\s+nada|de\s+uma\s+vez|desde\s+já|a\s+partir\s+de\s+agora|daqui\s+em\s+diante|de\s+agora\s+em\s+diante|de\s+hoje\s+em\s+diante|em\s+primeiro\s+lugar|em\s+segundo\s+lugar|por\s+fim|ao\s+final|no\s+final|a\s+seguir|de\s+propósito|sem\s+querer|por\s+engano|em\s+silêncio|em\s+voz\s+alta|em\s+voz\s+baixa|de\s+bom\s+grado|a\s+contragosto|em\s+geral|em\s+particular|em\s+especial|de\s+qualquer\s+maneira|de\s+qualquer\s+modo|em\s+todo\s+caso|de\s+todo\s+modo|de\s+antemão|com\s+antecedência|em\s+cima\s+da\s+hora|de\s+última\s+hora|sem\s+demora|de\s+pronto|a\s+tempo|de\s+manhã|de\s+tarde|de\s+noite|de\s+madrugada|ao\s+amanhecer|ao\s+entardecer|ao\s+anoitecer|aos\s+poucos|pouco\s+a\s+pouco|passo\s+a\s+passo|mais\s+uma\s+vez|outra\s+vez|de\s+uma\s+só\s+vez|de\s+vez|a\s+sério|de\s+verdade|para\s+valer|por\s+descuido|por\s+distração|a\s+todo\s+custo|por\s+completo|por\s+inteiro|em\s+definitivo|a\s+longo\s+prazo|a\s+curto\s+prazo|a\s+médio\s+prazo|em\s+contrapartida|em\s+compensação|ao\s+contrário|a\s+princípio|em\s+princípio|a\s+rigor|em\s+tese|na\s+prática|no\s+fundo|por\s+sorte|por\s+azar|por\s+pouco|em\s+excesso|em\s+demasia|à\s+vontade|a\s+pedido|no\s+dia\s+seguinte|ao\s+cair\s+da\s+noite|de\s+toda\s+sorte|a\s+toda\s+hora|a\s+todo\s+instante|a\s+qualquer\s+custo|a\s+qualquer\s+preço|a\s+qualquer\s+tempo|em\s+qualquer\s+caso|em\s+hipótese\s+alguma|de\s+forma\s+alguma|de\s+jeito\s+nenhum|na\s+hora\s+certa|no\s+momento\s+certo|em\s+tempo\s+hábil|a\s+todo\s+vapor|a\s+toda\s+velocidade|fora\s+de\s+hora|a\s+seu\s+tempo|no\s+devido\s+tempo|ao\s+longo\s+do\s+tempo|dia\s+após\s+dia|dia\s+a\s+dia|hora\s+após\s+hora|de\s+dia\s+em\s+dia|de\s+mês\s+em\s+mês|vez\s+por\s+outra|uma\s+vez\s+ou\s+outra|muitas\s+vezes|em\s+tempo\s+real|a\s+qualquer\s+minuto|de\s+hora\s+marcada|em\s+cima\s+do\s+lance|de\s+última\s+hora|a\s+todo\s+tempo|o\s+tempo\s+todo|em\s+qualquer\s+momento|de\s+instante\s+em\s+instante|de\s+minuto\s+em\s+minuto|de\s+segundo\s+em\s+segundo|em\s+questão\s+de\s+minutos|em\s+questão\s+de\s+segundos|num\s+piscar\s+de\s+olhos|de\s+súbito|de\s+chofre|de\s+improviso|de\s+surpresa|sem\s+aviso|de\s+caso\s+pensado|lado\s+a\s+lado|cara\s+a\s+cara|frente\s+a\s+frente|em\s+conjunto|em\s+parceria|de\s+perto|[a-zà-öø-ÿ]+mente)\s+){0,2}(?:perguntar|procurar))(\s+(?:pela|pelo)\s+)(clara|rosa|vitória|vitoria|esperança|esperanca|marco)(?=\s+(?:(?:ontem|hoje|agora|cedo|depois|na|no|sobre|com|e|que)\b|amanhã(?![a-zà-öø-ÿ]))|[,.;!?]|\s*$)/gi,
    (_trecho, verbo: string, meio: string) => `${verbo}${meio}[nome removido]`,
  );
  out = out.replace(
    /\b(procurei|procurou|procuraram|procurarei|procurará|procurarão|procurando|encontrei|encontrou|encontraram|encontrarei|encontrará|encontrarão|encontrando|conheci|conheceu|conheceram|conhecerei|conhecerá|conhecerão|conhecendo|atendi|atendeu|atenderam|atenderei|atenderá|atenderão|atendendo|ajudei|ajudou|ajudaram|ajudarei|ajudará|ajudarão|ajudando|chamei|chamou|chamarei|chamará|chamarão|chamando|chamaram|procuramos|encontramos|conhecemos|atendemos|ajudamos|chamamos|procuraria|procuraríamos|procurariam|encontraria|encontraríamos|encontrariam|conheceria|conheceríamos|conheceriam|atenderia|atenderíamos|atenderiam|ajudaria|ajudaríamos|ajudariam|chamaria|chamaríamos|chamariam|(?:vou|vai|vamos|vão|irei|irá|iremos|irão|iria|iríamos|iriam)\s+(?:(?:já|logo|ainda|também|só|apenas|agora|hoje|amanhã|depois|cedo|sempre|nunca|talvez|mesmo|sim|antes|ontem|anteontem|tarde|aqui|ali|lá|aí|cá|perto|longe|dentro|fora|adiante|atrás|assim|então|enfim|bem|muito|pouco|bastante|demais|quase|somente|inclusive|sobretudo|depressa|devagar|direto|quiçá|porventura|jamais|acaso|tampouco|sequer|aliás|ademais|outrossim|afinal|outrora|melhor|mais|menos|mal|pior|tanto|quanto|tão|quão|oxalá|todavia|contudo|entretanto|porém|portanto|pois|mormente|acolá|além|aquém|acima|abaixo|diante|defronte|detrás|algures|alhures|nenhures|deveras|assaz|mui|sobremaneira|sobremodo|debalde|decerto|não|nem|muitíssimo|pouquíssimo|cedíssimo|tardíssimo|destarte|dessarte|antanho|agorinha|cedinho|devagarinho|rapidinho|pertinho|rapidíssimo|pertíssimo|longíssimo|junto|online|breve|súbito|embora|afora|rápido|manso|quieto|sozinho|presencial|remoto|virtual|digital|híbrido|síncrono|assíncrono|lento|calmo|tranquilo|atento|discreto|sereno|alegre|focado|concentrado|motivado|animado|confiante|seguro|firme|gentil|cordial|disposto|decidido|empenhado|dedicado|comprometido|entusiasmado|preparado|interessado|empolgado|orgulhoso|agradecido|pontual|assíduo|aplicado|esforçado|caprichoso|zeloso|cuidadoso|atencioso|prestativo|solícito|diligente|metódico|organizado|proativo|colaborativo|participativo|receptivo|acolhedor|respeitoso|educado|prestável|comunicativo|tolerante|flexível|adaptável|resiliente|perseverante|determinado|corajoso|otimista|esperançoso|generoso|solidário|leal|fiel|honesto|íntegro|sincero|transparente|empático|compreensivo|diplomático|equilibrado|sensato|contagiante|inspirador|motivador|encorajador|incentivador|estimulante|revigorante|edificante|cativante|envolvente|fascinante|de\s+olhos\s+firmes|de\s+ouvidos\s+abertos|com\s+a\s+mente\s+leve|com\s+o\s+espírito\s+leve|sem\s+receio\s+nenhum|sem\s+temor\s+nenhum|com\s+toda\s+a\s+energia|com\s+muita\s+energia|com\s+bastante\s+energia|com\s+grande\s+energia|de\s+forma\s+enérgica|de\s+maneira\s+enérgica|de\s+forma\s+firme|de\s+forma\s+constante|de\s+forma\s+perseverante|de\s+forma\s+tenaz|de\s+forma\s+resoluta|de\s+maneira\s+determinada|com\s+muita\s+determinação|de\s+forma\s+determinada|com\s+grande\s+determinação|com\s+bastante\s+determinação|com\s+toda\s+a\s+determinação|de\s+maneira\s+empenhada|com\s+muito\s+empenho|de\s+forma\s+empenhada|com\s+bastante\s+empenho|de\s+maneira\s+esforçada|com\s+muito\s+esforço|de\s+forma\s+esforçada|com\s+grande\s+esforço|com\s+bastante\s+esforço|com\s+todo\s+o\s+esforço|de\s+maneira\s+apurada|com\s+muito\s+apuro|de\s+forma\s+apurada|com\s+grande\s+apuro|com\s+bastante\s+apuro|com\s+todo\s+o\s+apuro|de\s+maneira\s+requintada|com\s+muito\s+requinte|de\s+forma\s+requintada|com\s+grande\s+requinte|com\s+bastante\s+requinte|com\s+todo\s+o\s+requinte|de\s+maneira\s+fina|com\s+muita\s+fineza|de\s+forma\s+fina|com\s+grande\s+fineza|com\s+bastante\s+fineza|com\s+toda\s+a\s+fineza|de\s+maneira\s+sutil|de\s+maneira\s+elegante|de\s+maneira\s+distinta|de\s+maneira\s+sofisticada|de\s+maneira\s+refinada|de\s+maneira\s+polida|de\s+maneira\s+urbana|de\s+maneira\s+civilizada|de\s+maneira\s+graciosa|de\s+maneira\s+encantadora|de\s+maneira\s+carismática|de\s+maneira\s+magnética|de\s+maneira\s+fascinante|de\s+maneira\s+admirável|de\s+maneira\s+reverente|de\s+maneira\s+venerável|de\s+maneira\s+estimável|de\s+maneira\s+considerada|de\s+maneira\s+deferente|de\s+maneira\s+honrosa|com\s+muita\s+sutileza|com\s+muita\s+elegância|com\s+muita\s+distinção|com\s+muita\s+sofisticação|com\s+muito\s+refinamento|com\s+muita\s+polidez|com\s+muita\s+urbanidade|com\s+muita\s+civilidade|com\s+muita\s+graciosidade|com\s+muito\s+encantamento|com\s+muito\s+carisma|com\s+muito\s+magnetismo|com\s+muito\s+fascínio|com\s+muita\s+admiração|com\s+muita\s+reverência|com\s+muita\s+veneração|com\s+muita\s+estima|com\s+muita\s+consideração|com\s+muita\s+deferência|com\s+muita\s+honra|de\s+forma\s+sutil|de\s+forma\s+elegante|de\s+forma\s+distinta|de\s+forma\s+sofisticada|de\s+forma\s+refinada|de\s+forma\s+polida|de\s+forma\s+urbana|de\s+forma\s+civilizada|de\s+forma\s+graciosa|de\s+forma\s+encantadora|de\s+forma\s+carismática|de\s+forma\s+magnética|de\s+forma\s+fascinante|de\s+forma\s+admirável|de\s+forma\s+reverente|de\s+forma\s+venerável|de\s+forma\s+estimável|de\s+forma\s+considerada|de\s+forma\s+deferente|de\s+forma\s+honrosa|com\s+grande\s+sutileza|com\s+grande\s+elegância|com\s+grande\s+distinção|com\s+grande\s+sofisticação|com\s+grande\s+refinamento|com\s+grande\s+polidez|com\s+grande\s+urbanidade|com\s+grande\s+civilidade|com\s+grande\s+graciosidade|com\s+grande\s+encantamento|com\s+grande\s+carisma|com\s+grande\s+magnetismo|com\s+grande\s+fascínio|com\s+grande\s+admiração|com\s+grande\s+reverência|com\s+grande\s+veneração|com\s+grande\s+estima|com\s+grande\s+consideração|com\s+grande\s+deferência|com\s+grande\s+honra|com\s+bastante\s+sutileza|com\s+bastante\s+elegância|com\s+bastante\s+distinção|com\s+bastante\s+sofisticação|com\s+bastante\s+refinamento|com\s+bastante\s+polidez|com\s+bastante\s+urbanidade|com\s+bastante\s+civilidade|com\s+bastante\s+graciosidade|com\s+bastante\s+encantamento|com\s+bastante\s+carisma|com\s+bastante\s+magnetismo|com\s+bastante\s+fascínio|com\s+bastante\s+admiração|com\s+bastante\s+reverência|com\s+bastante\s+veneração|com\s+bastante\s+estima|com\s+bastante\s+consideração|com\s+bastante\s+deferência|com\s+bastante\s+honra|com\s+toda\s+a\s+sutileza|com\s+toda\s+a\s+elegância|com\s+toda\s+a\s+distinção|com\s+toda\s+a\s+sofisticação|com\s+todo\s+o\s+refinamento|com\s+toda\s+a\s+polidez|com\s+toda\s+a\s+urbanidade|com\s+toda\s+a\s+civilidade|com\s+toda\s+a\s+graciosidade|com\s+todo\s+o\s+encantamento|com\s+todo\s+o\s+carisma|com\s+todo\s+o\s+magnetismo|com\s+todo\s+o\s+fascínio|com\s+toda\s+a\s+admiração|com\s+toda\s+a\s+reverência|com\s+toda\s+a\s+veneração|com\s+toda\s+a\s+estima|com\s+toda\s+a\s+consideração|com\s+toda\s+a\s+deferência|com\s+toda\s+a\s+honra|de\s+coração\s+firme|de\s+sorriso\s+sereno|com\s+o\s+coração\s+firme|de\s+alma\s+firme|de\s+olhos\s+tranquilos|de\s+ouvidos\s+firmes|de\s+olhos\s+vivos|de\s+ouvidos\s+ligados|com\s+a\s+mente\s+focada|com\s+o\s+espírito\s+aberto|sem\s+receio\s+algum|sem\s+temor\s+algum|com\s+toda\s+a\s+disposição|com\s+muita\s+disposição|com\s+bastante\s+dedicação|com\s+grande\s+cuidado|de\s+forma\s+dedicada|de\s+maneira\s+dedicada|de\s+forma\s+cuidadosa|com\s+a\s+alma\s+serena|de\s+coração\s+disposto|de\s+sorriso\s+leve|com\s+o\s+coração\s+sereno|de\s+alma\s+serena|de\s+olhos\s+serenos|de\s+portas\s+abertas|de\s+coração\s+leve|de\s+alma\s+leve|com\s+a\s+cabeça\s+fria|com\s+o\s+coração\s+tranquilo|sem\s+pressa\s+nenhuma|sem\s+nenhuma\s+pressa|sob\s+hipótese\s+alguma|de\s+maneira\s+alguma|com\s+toda\s+a\s+atenção|com\s+muita\s+atenção|com\s+bastante\s+cuidado|com\s+todo\s+o\s+empenho|com\s+grande\s+empenho|de\s+forma\s+tranquila|de\s+forma\s+responsável|de\s+forma\s+comprometida|de\s+forma\s+aplicada|de\s+forma\s+primorosa|de\s+forma\s+esmerada|de\s+forma\s+minuciosa|de\s+maneira\s+tranquila|de\s+maneira\s+responsável|de\s+maneira\s+comprometida|de\s+maneira\s+aplicada|de\s+maneira\s+primorosa|de\s+maneira\s+esmerada|de\s+maneira\s+minuciosa|de\s+forma\s+calma|com\s+espírito\s+leve|de\s+peito\s+leve|de\s+braços\s+cruzados|de\s+olhos\s+bem\s+abertos|de\s+ouvidos\s+bem\s+abertos|com\s+a\s+mente\s+aberta|com\s+a\s+mente\s+tranquila|com\s+o\s+espírito\s+tranquilo|sem\s+pressa\s+alguma|sem\s+nenhuma\s+dúvida|com\s+toda\s+a\s+paciência|com\s+muita\s+paciência|com\s+bastante\s+atenção|com\s+todo\s+o\s+zelo|de\s+maneira\s+zelosa|com\s+muito\s+zelo|de\s+forma\s+zelosa|de\s+maneira\s+afincada|de\s+maneira\s+devotada|de\s+maneira\s+fervorosa|de\s+maneira\s+entusiasmada|de\s+maneira\s+animada|de\s+maneira\s+vigorosa|de\s+maneira\s+aguerrida|de\s+maneira\s+brava|de\s+maneira\s+corajosa|de\s+maneira\s+ousada|de\s+maneira\s+audaciosa|de\s+maneira\s+intrépida|de\s+maneira\s+destemida|de\s+maneira\s+firme|de\s+maneira\s+constante|de\s+maneira\s+perseverante|de\s+maneira\s+tenaz|de\s+maneira\s+resoluta|com\s+muito\s+afinco|com\s+muita\s+devoção|com\s+muito\s+fervor|com\s+muito\s+entusiasmo|com\s+muito\s+ânimo|com\s+muito\s+vigor|com\s+muita\s+garra|com\s+muita\s+bravura|com\s+muita\s+coragem|com\s+muita\s+ousadia|com\s+muita\s+audácia|com\s+muita\s+intrepidez|com\s+muito\s+destemor|com\s+muita\s+firmeza|com\s+muita\s+constância|com\s+muita\s+perseverança|com\s+muita\s+tenacidade|com\s+muita\s+resolução|de\s+forma\s+afincada|de\s+forma\s+devotada|de\s+forma\s+fervorosa|de\s+forma\s+entusiasmada|de\s+forma\s+animada|de\s+forma\s+vigorosa|de\s+forma\s+aguerrida|de\s+forma\s+brava|de\s+forma\s+corajosa|de\s+forma\s+ousada|de\s+forma\s+audaciosa|de\s+forma\s+intrépida|de\s+forma\s+destemida|com\s+grande\s+afinco|com\s+grande\s+devoção|com\s+grande\s+fervor|com\s+grande\s+entusiasmo|com\s+grande\s+ânimo|com\s+grande\s+vigor|com\s+grande\s+garra|com\s+grande\s+bravura|com\s+grande\s+coragem|com\s+grande\s+ousadia|com\s+grande\s+audácia|com\s+grande\s+intrepidez|com\s+grande\s+destemor|com\s+grande\s+firmeza|com\s+grande\s+constância|com\s+grande\s+perseverança|com\s+grande\s+tenacidade|com\s+grande\s+resolução|com\s+bastante\s+afinco|com\s+bastante\s+devoção|com\s+bastante\s+fervor|com\s+bastante\s+entusiasmo|com\s+bastante\s+ânimo|com\s+bastante\s+vigor|com\s+bastante\s+garra|com\s+bastante\s+bravura|com\s+bastante\s+coragem|com\s+bastante\s+ousadia|com\s+bastante\s+audácia|com\s+bastante\s+intrepidez|com\s+bastante\s+destemor|com\s+bastante\s+firmeza|com\s+bastante\s+constância|com\s+bastante\s+perseverança|com\s+bastante\s+tenacidade|com\s+bastante\s+resolução|com\s+todo\s+o\s+afinco|com\s+toda\s+a\s+devoção|com\s+todo\s+o\s+fervor|com\s+todo\s+o\s+entusiasmo|com\s+todo\s+o\s+ânimo|com\s+todo\s+o\s+vigor|com\s+toda\s+a\s+garra|com\s+toda\s+a\s+bravura|com\s+toda\s+a\s+coragem|com\s+toda\s+a\s+ousadia|com\s+toda\s+a\s+audácia|com\s+toda\s+a\s+intrepidez|com\s+todo\s+o\s+destemor|com\s+toda\s+a\s+firmeza|com\s+toda\s+a\s+constância|com\s+toda\s+a\s+perseverança|com\s+toda\s+a\s+tenacidade|com\s+toda\s+a\s+resolução|com\s+grande\s+zelo|de\s+forma\s+serena|com\s+o\s+coração\s+aberto|com\s+os\s+braços\s+abertos|com\s+muita\s+calma|com\s+bastante\s+calma|de\s+espírito\s+leve|sem\s+medo\s+nenhum|com\s+toda\s+a\s+confiança|com\s+muita\s+confiança|de\s+forma\s+confiante|com\s+toda\s+a\s+serenidade|de\s+boa\s+vontade|sem\s+medo\s+algum|com\s+muita\s+serenidade|de\s+maneira\s+leve|com\s+boa\s+vontade|com\s+muito\s+carinho|de\s+forma\s+carinhosa|com\s+toda\s+a\s+gentileza|de\s+forma\s+gentil|com\s+muita\s+gentileza|de\s+maneira\s+gentil|com\s+bastante\s+serenidade|com\s+bastante\s+carinho|de\s+maneira\s+carinhosa|com\s+muita\s+leveza|com\s+bastante\s+gentileza|com\s+muita\s+delicadeza|de\s+maneira\s+delicada|com\s+bastante\s+leveza|com\s+muita\s+ternura|de\s+maneira\s+terna|com\s+bastante\s+delicadeza|de\s+forma\s+delicada|com\s+bastante\s+ternura|de\s+forma\s+terna|com\s+muita\s+doçura|de\s+maneira\s+doce|com\s+bastante\s+doçura|de\s+forma\s+doce|com\s+muito\s+afeto|de\s+maneira\s+afetuosa|com\s+bastante\s+afeto|de\s+forma\s+afetuosa|com\s+todo\s+o\s+afeto|com\s+toda\s+a\s+doçura|com\s+grande\s+afeto|de\s+forma\s+afetiva|de\s+maneira\s+afetiva|com\s+grande\s+doçura|com\s+toda\s+a\s+ternura|com\s+grande\s+ternura|de\s+maneira\s+amorosa|com\s+muito\s+amor|de\s+forma\s+amorosa|com\s+grande\s+carinho|com\s+todo\s+o\s+amor|com\s+bastante\s+amor|com\s+grande\s+amor|com\s+toda\s+a\s+afeição|com\s+grande\s+afeição|com\s+muito\s+apreço|com\s+grande\s+apreço|de\s+maneira\s+calorosa|com\s+bastante\s+afeição|com\s+todo\s+o\s+apreço|com\s+bastante\s+apreço|de\s+forma\s+calorosa|de\s+maneira\s+acolhedora|com\s+muito\s+acolhimento|de\s+forma\s+acolhedora|com\s+grande\s+acolhimento|com\s+bastante\s+acolhimento|com\s+todo\s+o\s+acolhimento|de\s+maneira\s+receptiva|com\s+muita\s+receptividade|de\s+forma\s+receptiva|com\s+grande\s+receptividade|com\s+bastante\s+receptividade|com\s+toda\s+a\s+receptividade|de\s+maneira\s+hospitaleira|com\s+muita\s+hospitalidade|de\s+forma\s+hospitaleira|com\s+grande\s+hospitalidade|com\s+bastante\s+hospitalidade|com\s+toda\s+a\s+hospitalidade|de\s+maneira\s+cordial|com\s+muita\s+cordialidade|de\s+forma\s+cordial|com\s+grande\s+cordialidade|com\s+bastante\s+cordialidade|com\s+toda\s+a\s+cordialidade|de\s+maneira\s+amável|com\s+muita\s+amabilidade|de\s+forma\s+amável|com\s+grande\s+amabilidade|com\s+bastante\s+amabilidade|com\s+toda\s+a\s+amabilidade|de\s+maneira\s+simpática|de\s+maneira\s+afável|de\s+maneira\s+amigável|de\s+maneira\s+cortês|de\s+maneira\s+educada|de\s+maneira\s+generosa|de\s+maneira\s+bondosa|de\s+maneira\s+benevolente|de\s+maneira\s+altruísta|de\s+maneira\s+solidária|com\s+muita\s+simpatia|com\s+muita\s+afabilidade|com\s+muita\s+amigabilidade|com\s+muita\s+cortesia|com\s+muita\s+educação|com\s+muita\s+generosidade|com\s+muita\s+bondade|com\s+muita\s+benevolência|com\s+muito\s+altruísmo|com\s+muita\s+solidariedade|de\s+forma\s+simpática|de\s+forma\s+afável|de\s+forma\s+amigável|de\s+forma\s+cortês|de\s+forma\s+educada|de\s+forma\s+generosa|de\s+forma\s+bondosa|de\s+forma\s+benevolente|de\s+forma\s+altruísta|de\s+forma\s+solidária|com\s+grande\s+simpatia|com\s+grande\s+afabilidade|com\s+grande\s+amigabilidade|com\s+grande\s+cortesia|com\s+grande\s+educação|com\s+grande\s+generosidade|com\s+grande\s+bondade|com\s+grande\s+benevolência|com\s+grande\s+altruísmo|com\s+grande\s+solidariedade|com\s+bastante\s+simpatia|com\s+bastante\s+afabilidade|com\s+bastante\s+amigabilidade|com\s+bastante\s+cortesia|com\s+bastante\s+educação|com\s+bastante\s+generosidade|com\s+bastante\s+bondade|com\s+bastante\s+benevolência|com\s+bastante\s+altruísmo|com\s+bastante\s+solidariedade|com\s+toda\s+a\s+simpatia|com\s+toda\s+a\s+afabilidade|com\s+toda\s+a\s+amigabilidade|com\s+toda\s+a\s+cortesia|com\s+toda\s+a\s+educação|com\s+toda\s+a\s+generosidade|com\s+toda\s+a\s+bondade|com\s+toda\s+a\s+benevolência|com\s+todo\s+o\s+altruísmo|com\s+toda\s+a\s+solidariedade|de\s+maneira\s+prestativa|de\s+maneira\s+solícita|com\s+muita\s+prestatividade|com\s+muita\s+solicitude|de\s+forma\s+prestativa|de\s+forma\s+solícita|com\s+grande\s+prestatividade|com\s+grande\s+solicitude|com\s+bastante\s+prestatividade|com\s+bastante\s+solicitude|com\s+toda\s+a\s+prestatividade|com\s+toda\s+a\s+solicitude|de\s+maneira\s+diligente|com\s+muita\s+diligência|de\s+forma\s+diligente|com\s+grande\s+diligência|com\s+bastante\s+diligência|com\s+toda\s+a\s+diligência|de\s+maneira\s+caprichosa|de\s+maneira\s+organizada|de\s+maneira\s+pontual|de\s+maneira\s+metódica|de\s+maneira\s+rigorosa|de\s+maneira\s+criteriosa|de\s+maneira\s+cautelosa|de\s+maneira\s+prudente|de\s+maneira\s+sensata|de\s+maneira\s+equilibrada|de\s+maneira\s+ponderada|com\s+muito\s+capricho|com\s+muita\s+organização|com\s+muita\s+pontualidade|com\s+muito\s+método|com\s+muito\s+rigor|com\s+muito\s+critério|com\s+muita\s+cautela|com\s+muita\s+prudência|com\s+muita\s+sensatez|com\s+muito\s+equilíbrio|com\s+muita\s+ponderação|com\s+muita\s+tranquilidade|com\s+muita\s+responsabilidade|com\s+muito\s+compromisso|com\s+muita\s+aplicação|com\s+muito\s+primor|com\s+muito\s+esmero|com\s+muita\s+minúcia|de\s+forma\s+caprichosa|de\s+forma\s+organizada|de\s+forma\s+pontual|de\s+forma\s+metódica|de\s+forma\s+rigorosa|de\s+forma\s+criteriosa|de\s+forma\s+cautelosa|de\s+forma\s+prudente|de\s+forma\s+sensata|de\s+forma\s+equilibrada|de\s+forma\s+ponderada|com\s+grande\s+capricho|com\s+grande\s+organização|com\s+grande\s+pontualidade|com\s+grande\s+método|com\s+grande\s+rigor|com\s+grande\s+critério|com\s+grande\s+cautela|com\s+grande\s+prudência|com\s+grande\s+sensatez|com\s+grande\s+equilíbrio|com\s+grande\s+ponderação|com\s+grande\s+tranquilidade|com\s+grande\s+responsabilidade|com\s+grande\s+compromisso|com\s+grande\s+aplicação|com\s+grande\s+primor|com\s+grande\s+esmero|com\s+grande\s+minúcia|com\s+bastante\s+capricho|com\s+bastante\s+organização|com\s+bastante\s+pontualidade|com\s+bastante\s+método|com\s+bastante\s+rigor|com\s+bastante\s+critério|com\s+bastante\s+cautela|com\s+bastante\s+prudência|com\s+bastante\s+sensatez|com\s+bastante\s+equilíbrio|com\s+bastante\s+ponderação|com\s+bastante\s+tranquilidade|com\s+bastante\s+responsabilidade|com\s+bastante\s+compromisso|com\s+bastante\s+aplicação|com\s+bastante\s+primor|com\s+bastante\s+esmero|com\s+bastante\s+minúcia|com\s+todo\s+o\s+capricho|com\s+toda\s+a\s+organização|com\s+toda\s+a\s+pontualidade|com\s+todo\s+o\s+método|com\s+todo\s+o\s+rigor|com\s+todo\s+o\s+critério|com\s+toda\s+a\s+cautela|com\s+toda\s+a\s+prudência|com\s+toda\s+a\s+sensatez|com\s+todo\s+o\s+equilíbrio|com\s+toda\s+a\s+ponderação|com\s+toda\s+a\s+tranquilidade|com\s+toda\s+a\s+responsabilidade|com\s+todo\s+o\s+compromisso|com\s+toda\s+a\s+aplicação|com\s+todo\s+o\s+primor|com\s+todo\s+o\s+esmero|com\s+toda\s+a\s+minúcia|de\s+maneira\s+detalhada|com\s+muito\s+detalhe|de\s+forma\s+detalhada|com\s+grande\s+detalhe|com\s+bastante\s+detalhe|com\s+todo\s+o\s+detalhe|de\s+maneira\s+serena|de\s+forma\s+leve|de\s+peito\s+tranquilo|com\s+a\s+alma\s+leve|de\s+coração\s+tranquilo|de\s+olhos\s+atentos|de\s+ouvidos\s+atentos|com\s+a\s+mente\s+serena|com\s+o\s+espírito\s+sereno|sem\s+qualquer\s+pressa|sem\s+qualquer\s+dúvida|com\s+toda\s+a\s+dedicação|com\s+muita\s+dedicação|com\s+bastante\s+zelo|com\s+grande\s+dedicação|de\s+forma\s+paciente|de\s+maneira\s+paciente|de\s+forma\s+atenta|de\s+peito\s+sereno|com\s+a\s+alma\s+tranquila|de\s+coração\s+sereno|de\s+sorriso\s+aberto|com\s+o\s+coração\s+leve|de\s+alma\s+tranquila|em\s+boa\s+hora|na\s+hora\s+exata|no\s+momento\s+exato|em\s+momento\s+oportuno|custe\s+o\s+que\s+custar|por\s+bem\s+ou\s+por\s+mal|de\s+uma\s+forma\s+ou\s+de\s+outra|querendo\s+ou\s+não|gostando\s+ou\s+não|de\s+bom\s+humor|de\s+mau\s+humor|em\s+alto\s+e\s+bom\s+som|a\s+plenos\s+pulmões|de\s+peito\s+aberto|de\s+coração\s+aberto|com\s+toda\s+a\s+calma|com\s+calma|com\s+paciência|com\s+cuidado|de\s+mãos\s+dadas|de\s+braços\s+abertos|de\s+cabeça\s+erguida|de\s+olhos\s+fechados|com\s+todo\s+o\s+respeito|com\s+toda\s+a\s+certeza|com\s+todo\s+o\s+carinho|com\s+todo\s+o\s+cuidado|a\s+passos\s+largos|em\s+ritmo\s+acelerado|sem\s+sombra\s+de\s+dúvida|sem\s+medo\s+de\s+errar|por\s+via\s+de\s+regra|em\s+linhas\s+gerais|de\s+um\s+modo\s+geral|a\s+bem\s+da\s+verdade|em\s+última\s+análise|ao\s+pé\s+da\s+letra|com\s+os\s+pés\s+no\s+chão|de\s+vez\s+em\s+quando|daqui\s+a\s+pouco|o\s+quanto\s+antes|de\s+novo|em\s+breve|sem\s+dúvida|com\s+certeza|mais\s+tarde|de\s+imediato|por\s+enquanto|às\s+vezes|em\s+seguida|de\s+repente|por\s+acaso|sem\s+falta|com\s+urgência|de\s+pressa|pela\s+manhã|pela\s+tarde|à\s+noite|logo\s+mais|a\s+qualquer\s+momento|a\s+todo\s+momento|a\s+qualquer\s+hora|em\s+algum\s+momento|em\s+outro\s+momento|em\s+pouco\s+tempo|dentro\s+em\s+pouco|em\s+instantes|por\s+ora|por\s+agora|neste\s+momento|nesse\s+momento|ao\s+mesmo\s+tempo|de\s+tempos\s+em\s+tempos|de\s+quando\s+em\s+quando|de\s+hora\s+em\s+hora|a\s+qualquer\s+instante|de\s+qualquer\s+forma|de\s+qualquer\s+jeito|por\s+via\s+das\s+dúvidas|antes\s+de\s+mais\s+nada|de\s+uma\s+vez|desde\s+já|a\s+partir\s+de\s+agora|daqui\s+em\s+diante|de\s+agora\s+em\s+diante|de\s+hoje\s+em\s+diante|em\s+primeiro\s+lugar|em\s+segundo\s+lugar|por\s+fim|ao\s+final|no\s+final|a\s+seguir|de\s+propósito|sem\s+querer|por\s+engano|em\s+silêncio|em\s+voz\s+alta|em\s+voz\s+baixa|de\s+bom\s+grado|a\s+contragosto|em\s+geral|em\s+particular|em\s+especial|de\s+qualquer\s+maneira|de\s+qualquer\s+modo|em\s+todo\s+caso|de\s+todo\s+modo|de\s+antemão|com\s+antecedência|em\s+cima\s+da\s+hora|de\s+última\s+hora|sem\s+demora|de\s+pronto|a\s+tempo|de\s+manhã|de\s+tarde|de\s+noite|de\s+madrugada|ao\s+amanhecer|ao\s+entardecer|ao\s+anoitecer|aos\s+poucos|pouco\s+a\s+pouco|passo\s+a\s+passo|mais\s+uma\s+vez|outra\s+vez|de\s+uma\s+só\s+vez|de\s+vez|a\s+sério|de\s+verdade|para\s+valer|por\s+descuido|por\s+distração|a\s+todo\s+custo|por\s+completo|por\s+inteiro|em\s+definitivo|a\s+longo\s+prazo|a\s+curto\s+prazo|a\s+médio\s+prazo|em\s+contrapartida|em\s+compensação|ao\s+contrário|a\s+princípio|em\s+princípio|a\s+rigor|em\s+tese|na\s+prática|no\s+fundo|por\s+sorte|por\s+azar|por\s+pouco|em\s+excesso|em\s+demasia|à\s+vontade|a\s+pedido|no\s+dia\s+seguinte|ao\s+cair\s+da\s+noite|de\s+toda\s+sorte|a\s+toda\s+hora|a\s+todo\s+instante|a\s+qualquer\s+custo|a\s+qualquer\s+preço|a\s+qualquer\s+tempo|em\s+qualquer\s+caso|em\s+hipótese\s+alguma|de\s+forma\s+alguma|de\s+jeito\s+nenhum|na\s+hora\s+certa|no\s+momento\s+certo|em\s+tempo\s+hábil|a\s+todo\s+vapor|a\s+toda\s+velocidade|fora\s+de\s+hora|a\s+seu\s+tempo|no\s+devido\s+tempo|ao\s+longo\s+do\s+tempo|dia\s+após\s+dia|dia\s+a\s+dia|hora\s+após\s+hora|de\s+dia\s+em\s+dia|de\s+mês\s+em\s+mês|vez\s+por\s+outra|uma\s+vez\s+ou\s+outra|muitas\s+vezes|em\s+tempo\s+real|a\s+qualquer\s+minuto|de\s+hora\s+marcada|em\s+cima\s+do\s+lance|de\s+última\s+hora|a\s+todo\s+tempo|o\s+tempo\s+todo|em\s+qualquer\s+momento|de\s+instante\s+em\s+instante|de\s+minuto\s+em\s+minuto|de\s+segundo\s+em\s+segundo|em\s+questão\s+de\s+minutos|em\s+questão\s+de\s+segundos|num\s+piscar\s+de\s+olhos|de\s+súbito|de\s+chofre|de\s+improviso|de\s+surpresa|sem\s+aviso|de\s+caso\s+pensado|lado\s+a\s+lado|cara\s+a\s+cara|frente\s+a\s+frente|em\s+conjunto|em\s+parceria|de\s+perto|[a-zà-öø-ÿ]+mente)\s+){0,2}(?:procurar|encontrar|conhecer|atender|ajudar|chamar))(\s+(?:a\s+|o\s+)?)(clara|rosa|vitória|vitoria|esperança|esperanca|marco)(?=\s+(?:(?:ontem|hoje|agora|cedo|depois|na|no|sobre|com|e|que)\b|amanhã(?![a-zà-öø-ÿ]))|[,.;!?]|\s*$)/gi,
    (_trecho, verbo: string, meio: string) => `${verbo}${meio}[nome removido]`,
  );
  out = out.replace(
    /\b(falei|falou|falarei|falará|falarão|falando|falaram|conversei|conversou|conversarei|conversará|conversarão|conversando|conversaram|comentei|comentou|comentaram|comentarei|comentará|comentarão|comentando|falamos|conversamos|comentamos|falaria|falaríamos|falariam|conversaria|conversaríamos|conversariam|comentaria|comentaríamos|comentariam|(?:vou|vai|vamos|vão|irei|irá|iremos|irão|iria|iríamos|iriam)\s+(?:(?:já|logo|ainda|também|só|apenas|agora|hoje|amanhã|depois|cedo|sempre|nunca|talvez|mesmo|sim|antes|ontem|anteontem|tarde|aqui|ali|lá|aí|cá|perto|longe|dentro|fora|adiante|atrás|assim|então|enfim|bem|muito|pouco|bastante|demais|quase|somente|inclusive|sobretudo|depressa|devagar|direto|quiçá|porventura|jamais|acaso|tampouco|sequer|aliás|ademais|outrossim|afinal|outrora|melhor|mais|menos|mal|pior|tanto|quanto|tão|quão|oxalá|todavia|contudo|entretanto|porém|portanto|pois|mormente|acolá|além|aquém|acima|abaixo|diante|defronte|detrás|algures|alhures|nenhures|deveras|assaz|mui|sobremaneira|sobremodo|debalde|decerto|não|nem|muitíssimo|pouquíssimo|cedíssimo|tardíssimo|destarte|dessarte|antanho|agorinha|cedinho|devagarinho|rapidinho|pertinho|rapidíssimo|pertíssimo|longíssimo|junto|online|breve|súbito|embora|afora|rápido|manso|quieto|sozinho|presencial|remoto|virtual|digital|híbrido|síncrono|assíncrono|lento|calmo|tranquilo|atento|discreto|sereno|alegre|focado|concentrado|motivado|animado|confiante|seguro|firme|gentil|cordial|disposto|decidido|empenhado|dedicado|comprometido|entusiasmado|preparado|interessado|empolgado|orgulhoso|agradecido|pontual|assíduo|aplicado|esforçado|caprichoso|zeloso|cuidadoso|atencioso|prestativo|solícito|diligente|metódico|organizado|proativo|colaborativo|participativo|receptivo|acolhedor|respeitoso|educado|prestável|comunicativo|tolerante|flexível|adaptável|resiliente|perseverante|determinado|corajoso|otimista|esperançoso|generoso|solidário|leal|fiel|honesto|íntegro|sincero|transparente|empático|compreensivo|diplomático|equilibrado|sensato|contagiante|inspirador|motivador|encorajador|incentivador|estimulante|revigorante|edificante|cativante|envolvente|fascinante|de\s+olhos\s+firmes|de\s+ouvidos\s+abertos|com\s+a\s+mente\s+leve|com\s+o\s+espírito\s+leve|sem\s+receio\s+nenhum|sem\s+temor\s+nenhum|com\s+toda\s+a\s+energia|com\s+muita\s+energia|com\s+bastante\s+energia|com\s+grande\s+energia|de\s+forma\s+enérgica|de\s+maneira\s+enérgica|de\s+forma\s+firme|de\s+forma\s+constante|de\s+forma\s+perseverante|de\s+forma\s+tenaz|de\s+forma\s+resoluta|de\s+maneira\s+determinada|com\s+muita\s+determinação|de\s+forma\s+determinada|com\s+grande\s+determinação|com\s+bastante\s+determinação|com\s+toda\s+a\s+determinação|de\s+maneira\s+empenhada|com\s+muito\s+empenho|de\s+forma\s+empenhada|com\s+bastante\s+empenho|de\s+maneira\s+esforçada|com\s+muito\s+esforço|de\s+forma\s+esforçada|com\s+grande\s+esforço|com\s+bastante\s+esforço|com\s+todo\s+o\s+esforço|de\s+maneira\s+apurada|com\s+muito\s+apuro|de\s+forma\s+apurada|com\s+grande\s+apuro|com\s+bastante\s+apuro|com\s+todo\s+o\s+apuro|de\s+maneira\s+requintada|com\s+muito\s+requinte|de\s+forma\s+requintada|com\s+grande\s+requinte|com\s+bastante\s+requinte|com\s+todo\s+o\s+requinte|de\s+maneira\s+fina|com\s+muita\s+fineza|de\s+forma\s+fina|com\s+grande\s+fineza|com\s+bastante\s+fineza|com\s+toda\s+a\s+fineza|de\s+maneira\s+sutil|de\s+maneira\s+elegante|de\s+maneira\s+distinta|de\s+maneira\s+sofisticada|de\s+maneira\s+refinada|de\s+maneira\s+polida|de\s+maneira\s+urbana|de\s+maneira\s+civilizada|de\s+maneira\s+graciosa|de\s+maneira\s+encantadora|de\s+maneira\s+carismática|de\s+maneira\s+magnética|de\s+maneira\s+fascinante|de\s+maneira\s+admirável|de\s+maneira\s+reverente|de\s+maneira\s+venerável|de\s+maneira\s+estimável|de\s+maneira\s+considerada|de\s+maneira\s+deferente|de\s+maneira\s+honrosa|com\s+muita\s+sutileza|com\s+muita\s+elegância|com\s+muita\s+distinção|com\s+muita\s+sofisticação|com\s+muito\s+refinamento|com\s+muita\s+polidez|com\s+muita\s+urbanidade|com\s+muita\s+civilidade|com\s+muita\s+graciosidade|com\s+muito\s+encantamento|com\s+muito\s+carisma|com\s+muito\s+magnetismo|com\s+muito\s+fascínio|com\s+muita\s+admiração|com\s+muita\s+reverência|com\s+muita\s+veneração|com\s+muita\s+estima|com\s+muita\s+consideração|com\s+muita\s+deferência|com\s+muita\s+honra|de\s+forma\s+sutil|de\s+forma\s+elegante|de\s+forma\s+distinta|de\s+forma\s+sofisticada|de\s+forma\s+refinada|de\s+forma\s+polida|de\s+forma\s+urbana|de\s+forma\s+civilizada|de\s+forma\s+graciosa|de\s+forma\s+encantadora|de\s+forma\s+carismática|de\s+forma\s+magnética|de\s+forma\s+fascinante|de\s+forma\s+admirável|de\s+forma\s+reverente|de\s+forma\s+venerável|de\s+forma\s+estimável|de\s+forma\s+considerada|de\s+forma\s+deferente|de\s+forma\s+honrosa|com\s+grande\s+sutileza|com\s+grande\s+elegância|com\s+grande\s+distinção|com\s+grande\s+sofisticação|com\s+grande\s+refinamento|com\s+grande\s+polidez|com\s+grande\s+urbanidade|com\s+grande\s+civilidade|com\s+grande\s+graciosidade|com\s+grande\s+encantamento|com\s+grande\s+carisma|com\s+grande\s+magnetismo|com\s+grande\s+fascínio|com\s+grande\s+admiração|com\s+grande\s+reverência|com\s+grande\s+veneração|com\s+grande\s+estima|com\s+grande\s+consideração|com\s+grande\s+deferência|com\s+grande\s+honra|com\s+bastante\s+sutileza|com\s+bastante\s+elegância|com\s+bastante\s+distinção|com\s+bastante\s+sofisticação|com\s+bastante\s+refinamento|com\s+bastante\s+polidez|com\s+bastante\s+urbanidade|com\s+bastante\s+civilidade|com\s+bastante\s+graciosidade|com\s+bastante\s+encantamento|com\s+bastante\s+carisma|com\s+bastante\s+magnetismo|com\s+bastante\s+fascínio|com\s+bastante\s+admiração|com\s+bastante\s+reverência|com\s+bastante\s+veneração|com\s+bastante\s+estima|com\s+bastante\s+consideração|com\s+bastante\s+deferência|com\s+bastante\s+honra|com\s+toda\s+a\s+sutileza|com\s+toda\s+a\s+elegância|com\s+toda\s+a\s+distinção|com\s+toda\s+a\s+sofisticação|com\s+todo\s+o\s+refinamento|com\s+toda\s+a\s+polidez|com\s+toda\s+a\s+urbanidade|com\s+toda\s+a\s+civilidade|com\s+toda\s+a\s+graciosidade|com\s+todo\s+o\s+encantamento|com\s+todo\s+o\s+carisma|com\s+todo\s+o\s+magnetismo|com\s+todo\s+o\s+fascínio|com\s+toda\s+a\s+admiração|com\s+toda\s+a\s+reverência|com\s+toda\s+a\s+veneração|com\s+toda\s+a\s+estima|com\s+toda\s+a\s+consideração|com\s+toda\s+a\s+deferência|com\s+toda\s+a\s+honra|de\s+coração\s+firme|de\s+sorriso\s+sereno|com\s+o\s+coração\s+firme|de\s+alma\s+firme|de\s+olhos\s+tranquilos|de\s+ouvidos\s+firmes|de\s+olhos\s+vivos|de\s+ouvidos\s+ligados|com\s+a\s+mente\s+focada|com\s+o\s+espírito\s+aberto|sem\s+receio\s+algum|sem\s+temor\s+algum|com\s+toda\s+a\s+disposição|com\s+muita\s+disposição|com\s+bastante\s+dedicação|com\s+grande\s+cuidado|de\s+forma\s+dedicada|de\s+maneira\s+dedicada|de\s+forma\s+cuidadosa|com\s+a\s+alma\s+serena|de\s+coração\s+disposto|de\s+sorriso\s+leve|com\s+o\s+coração\s+sereno|de\s+alma\s+serena|de\s+olhos\s+serenos|de\s+portas\s+abertas|de\s+coração\s+leve|de\s+alma\s+leve|com\s+a\s+cabeça\s+fria|com\s+o\s+coração\s+tranquilo|sem\s+pressa\s+nenhuma|sem\s+nenhuma\s+pressa|sob\s+hipótese\s+alguma|de\s+maneira\s+alguma|com\s+toda\s+a\s+atenção|com\s+muita\s+atenção|com\s+bastante\s+cuidado|com\s+todo\s+o\s+empenho|com\s+grande\s+empenho|de\s+forma\s+tranquila|de\s+forma\s+responsável|de\s+forma\s+comprometida|de\s+forma\s+aplicada|de\s+forma\s+primorosa|de\s+forma\s+esmerada|de\s+forma\s+minuciosa|de\s+maneira\s+tranquila|de\s+maneira\s+responsável|de\s+maneira\s+comprometida|de\s+maneira\s+aplicada|de\s+maneira\s+primorosa|de\s+maneira\s+esmerada|de\s+maneira\s+minuciosa|de\s+forma\s+calma|com\s+espírito\s+leve|de\s+peito\s+leve|de\s+braços\s+cruzados|de\s+olhos\s+bem\s+abertos|de\s+ouvidos\s+bem\s+abertos|com\s+a\s+mente\s+aberta|com\s+a\s+mente\s+tranquila|com\s+o\s+espírito\s+tranquilo|sem\s+pressa\s+alguma|sem\s+nenhuma\s+dúvida|com\s+toda\s+a\s+paciência|com\s+muita\s+paciência|com\s+bastante\s+atenção|com\s+todo\s+o\s+zelo|de\s+maneira\s+zelosa|com\s+muito\s+zelo|de\s+forma\s+zelosa|de\s+maneira\s+afincada|de\s+maneira\s+devotada|de\s+maneira\s+fervorosa|de\s+maneira\s+entusiasmada|de\s+maneira\s+animada|de\s+maneira\s+vigorosa|de\s+maneira\s+aguerrida|de\s+maneira\s+brava|de\s+maneira\s+corajosa|de\s+maneira\s+ousada|de\s+maneira\s+audaciosa|de\s+maneira\s+intrépida|de\s+maneira\s+destemida|de\s+maneira\s+firme|de\s+maneira\s+constante|de\s+maneira\s+perseverante|de\s+maneira\s+tenaz|de\s+maneira\s+resoluta|com\s+muito\s+afinco|com\s+muita\s+devoção|com\s+muito\s+fervor|com\s+muito\s+entusiasmo|com\s+muito\s+ânimo|com\s+muito\s+vigor|com\s+muita\s+garra|com\s+muita\s+bravura|com\s+muita\s+coragem|com\s+muita\s+ousadia|com\s+muita\s+audácia|com\s+muita\s+intrepidez|com\s+muito\s+destemor|com\s+muita\s+firmeza|com\s+muita\s+constância|com\s+muita\s+perseverança|com\s+muita\s+tenacidade|com\s+muita\s+resolução|de\s+forma\s+afincada|de\s+forma\s+devotada|de\s+forma\s+fervorosa|de\s+forma\s+entusiasmada|de\s+forma\s+animada|de\s+forma\s+vigorosa|de\s+forma\s+aguerrida|de\s+forma\s+brava|de\s+forma\s+corajosa|de\s+forma\s+ousada|de\s+forma\s+audaciosa|de\s+forma\s+intrépida|de\s+forma\s+destemida|com\s+grande\s+afinco|com\s+grande\s+devoção|com\s+grande\s+fervor|com\s+grande\s+entusiasmo|com\s+grande\s+ânimo|com\s+grande\s+vigor|com\s+grande\s+garra|com\s+grande\s+bravura|com\s+grande\s+coragem|com\s+grande\s+ousadia|com\s+grande\s+audácia|com\s+grande\s+intrepidez|com\s+grande\s+destemor|com\s+grande\s+firmeza|com\s+grande\s+constância|com\s+grande\s+perseverança|com\s+grande\s+tenacidade|com\s+grande\s+resolução|com\s+bastante\s+afinco|com\s+bastante\s+devoção|com\s+bastante\s+fervor|com\s+bastante\s+entusiasmo|com\s+bastante\s+ânimo|com\s+bastante\s+vigor|com\s+bastante\s+garra|com\s+bastante\s+bravura|com\s+bastante\s+coragem|com\s+bastante\s+ousadia|com\s+bastante\s+audácia|com\s+bastante\s+intrepidez|com\s+bastante\s+destemor|com\s+bastante\s+firmeza|com\s+bastante\s+constância|com\s+bastante\s+perseverança|com\s+bastante\s+tenacidade|com\s+bastante\s+resolução|com\s+todo\s+o\s+afinco|com\s+toda\s+a\s+devoção|com\s+todo\s+o\s+fervor|com\s+todo\s+o\s+entusiasmo|com\s+todo\s+o\s+ânimo|com\s+todo\s+o\s+vigor|com\s+toda\s+a\s+garra|com\s+toda\s+a\s+bravura|com\s+toda\s+a\s+coragem|com\s+toda\s+a\s+ousadia|com\s+toda\s+a\s+audácia|com\s+toda\s+a\s+intrepidez|com\s+todo\s+o\s+destemor|com\s+toda\s+a\s+firmeza|com\s+toda\s+a\s+constância|com\s+toda\s+a\s+perseverança|com\s+toda\s+a\s+tenacidade|com\s+toda\s+a\s+resolução|com\s+grande\s+zelo|de\s+forma\s+serena|com\s+o\s+coração\s+aberto|com\s+os\s+braços\s+abertos|com\s+muita\s+calma|com\s+bastante\s+calma|de\s+espírito\s+leve|sem\s+medo\s+nenhum|com\s+toda\s+a\s+confiança|com\s+muita\s+confiança|de\s+forma\s+confiante|com\s+toda\s+a\s+serenidade|de\s+boa\s+vontade|sem\s+medo\s+algum|com\s+muita\s+serenidade|de\s+maneira\s+leve|com\s+boa\s+vontade|com\s+muito\s+carinho|de\s+forma\s+carinhosa|com\s+toda\s+a\s+gentileza|de\s+forma\s+gentil|com\s+muita\s+gentileza|de\s+maneira\s+gentil|com\s+bastante\s+serenidade|com\s+bastante\s+carinho|de\s+maneira\s+carinhosa|com\s+muita\s+leveza|com\s+bastante\s+gentileza|com\s+muita\s+delicadeza|de\s+maneira\s+delicada|com\s+bastante\s+leveza|com\s+muita\s+ternura|de\s+maneira\s+terna|com\s+bastante\s+delicadeza|de\s+forma\s+delicada|com\s+bastante\s+ternura|de\s+forma\s+terna|com\s+muita\s+doçura|de\s+maneira\s+doce|com\s+bastante\s+doçura|de\s+forma\s+doce|com\s+muito\s+afeto|de\s+maneira\s+afetuosa|com\s+bastante\s+afeto|de\s+forma\s+afetuosa|com\s+todo\s+o\s+afeto|com\s+toda\s+a\s+doçura|com\s+grande\s+afeto|de\s+forma\s+afetiva|de\s+maneira\s+afetiva|com\s+grande\s+doçura|com\s+toda\s+a\s+ternura|com\s+grande\s+ternura|de\s+maneira\s+amorosa|com\s+muito\s+amor|de\s+forma\s+amorosa|com\s+grande\s+carinho|com\s+todo\s+o\s+amor|com\s+bastante\s+amor|com\s+grande\s+amor|com\s+toda\s+a\s+afeição|com\s+grande\s+afeição|com\s+muito\s+apreço|com\s+grande\s+apreço|de\s+maneira\s+calorosa|com\s+bastante\s+afeição|com\s+todo\s+o\s+apreço|com\s+bastante\s+apreço|de\s+forma\s+calorosa|de\s+maneira\s+acolhedora|com\s+muito\s+acolhimento|de\s+forma\s+acolhedora|com\s+grande\s+acolhimento|com\s+bastante\s+acolhimento|com\s+todo\s+o\s+acolhimento|de\s+maneira\s+receptiva|com\s+muita\s+receptividade|de\s+forma\s+receptiva|com\s+grande\s+receptividade|com\s+bastante\s+receptividade|com\s+toda\s+a\s+receptividade|de\s+maneira\s+hospitaleira|com\s+muita\s+hospitalidade|de\s+forma\s+hospitaleira|com\s+grande\s+hospitalidade|com\s+bastante\s+hospitalidade|com\s+toda\s+a\s+hospitalidade|de\s+maneira\s+cordial|com\s+muita\s+cordialidade|de\s+forma\s+cordial|com\s+grande\s+cordialidade|com\s+bastante\s+cordialidade|com\s+toda\s+a\s+cordialidade|de\s+maneira\s+amável|com\s+muita\s+amabilidade|de\s+forma\s+amável|com\s+grande\s+amabilidade|com\s+bastante\s+amabilidade|com\s+toda\s+a\s+amabilidade|de\s+maneira\s+simpática|de\s+maneira\s+afável|de\s+maneira\s+amigável|de\s+maneira\s+cortês|de\s+maneira\s+educada|de\s+maneira\s+generosa|de\s+maneira\s+bondosa|de\s+maneira\s+benevolente|de\s+maneira\s+altruísta|de\s+maneira\s+solidária|com\s+muita\s+simpatia|com\s+muita\s+afabilidade|com\s+muita\s+amigabilidade|com\s+muita\s+cortesia|com\s+muita\s+educação|com\s+muita\s+generosidade|com\s+muita\s+bondade|com\s+muita\s+benevolência|com\s+muito\s+altruísmo|com\s+muita\s+solidariedade|de\s+forma\s+simpática|de\s+forma\s+afável|de\s+forma\s+amigável|de\s+forma\s+cortês|de\s+forma\s+educada|de\s+forma\s+generosa|de\s+forma\s+bondosa|de\s+forma\s+benevolente|de\s+forma\s+altruísta|de\s+forma\s+solidária|com\s+grande\s+simpatia|com\s+grande\s+afabilidade|com\s+grande\s+amigabilidade|com\s+grande\s+cortesia|com\s+grande\s+educação|com\s+grande\s+generosidade|com\s+grande\s+bondade|com\s+grande\s+benevolência|com\s+grande\s+altruísmo|com\s+grande\s+solidariedade|com\s+bastante\s+simpatia|com\s+bastante\s+afabilidade|com\s+bastante\s+amigabilidade|com\s+bastante\s+cortesia|com\s+bastante\s+educação|com\s+bastante\s+generosidade|com\s+bastante\s+bondade|com\s+bastante\s+benevolência|com\s+bastante\s+altruísmo|com\s+bastante\s+solidariedade|com\s+toda\s+a\s+simpatia|com\s+toda\s+a\s+afabilidade|com\s+toda\s+a\s+amigabilidade|com\s+toda\s+a\s+cortesia|com\s+toda\s+a\s+educação|com\s+toda\s+a\s+generosidade|com\s+toda\s+a\s+bondade|com\s+toda\s+a\s+benevolência|com\s+todo\s+o\s+altruísmo|com\s+toda\s+a\s+solidariedade|de\s+maneira\s+prestativa|de\s+maneira\s+solícita|com\s+muita\s+prestatividade|com\s+muita\s+solicitude|de\s+forma\s+prestativa|de\s+forma\s+solícita|com\s+grande\s+prestatividade|com\s+grande\s+solicitude|com\s+bastante\s+prestatividade|com\s+bastante\s+solicitude|com\s+toda\s+a\s+prestatividade|com\s+toda\s+a\s+solicitude|de\s+maneira\s+diligente|com\s+muita\s+diligência|de\s+forma\s+diligente|com\s+grande\s+diligência|com\s+bastante\s+diligência|com\s+toda\s+a\s+diligência|de\s+maneira\s+caprichosa|de\s+maneira\s+organizada|de\s+maneira\s+pontual|de\s+maneira\s+metódica|de\s+maneira\s+rigorosa|de\s+maneira\s+criteriosa|de\s+maneira\s+cautelosa|de\s+maneira\s+prudente|de\s+maneira\s+sensata|de\s+maneira\s+equilibrada|de\s+maneira\s+ponderada|com\s+muito\s+capricho|com\s+muita\s+organização|com\s+muita\s+pontualidade|com\s+muito\s+método|com\s+muito\s+rigor|com\s+muito\s+critério|com\s+muita\s+cautela|com\s+muita\s+prudência|com\s+muita\s+sensatez|com\s+muito\s+equilíbrio|com\s+muita\s+ponderação|com\s+muita\s+tranquilidade|com\s+muita\s+responsabilidade|com\s+muito\s+compromisso|com\s+muita\s+aplicação|com\s+muito\s+primor|com\s+muito\s+esmero|com\s+muita\s+minúcia|de\s+forma\s+caprichosa|de\s+forma\s+organizada|de\s+forma\s+pontual|de\s+forma\s+metódica|de\s+forma\s+rigorosa|de\s+forma\s+criteriosa|de\s+forma\s+cautelosa|de\s+forma\s+prudente|de\s+forma\s+sensata|de\s+forma\s+equilibrada|de\s+forma\s+ponderada|com\s+grande\s+capricho|com\s+grande\s+organização|com\s+grande\s+pontualidade|com\s+grande\s+método|com\s+grande\s+rigor|com\s+grande\s+critério|com\s+grande\s+cautela|com\s+grande\s+prudência|com\s+grande\s+sensatez|com\s+grande\s+equilíbrio|com\s+grande\s+ponderação|com\s+grande\s+tranquilidade|com\s+grande\s+responsabilidade|com\s+grande\s+compromisso|com\s+grande\s+aplicação|com\s+grande\s+primor|com\s+grande\s+esmero|com\s+grande\s+minúcia|com\s+bastante\s+capricho|com\s+bastante\s+organização|com\s+bastante\s+pontualidade|com\s+bastante\s+método|com\s+bastante\s+rigor|com\s+bastante\s+critério|com\s+bastante\s+cautela|com\s+bastante\s+prudência|com\s+bastante\s+sensatez|com\s+bastante\s+equilíbrio|com\s+bastante\s+ponderação|com\s+bastante\s+tranquilidade|com\s+bastante\s+responsabilidade|com\s+bastante\s+compromisso|com\s+bastante\s+aplicação|com\s+bastante\s+primor|com\s+bastante\s+esmero|com\s+bastante\s+minúcia|com\s+todo\s+o\s+capricho|com\s+toda\s+a\s+organização|com\s+toda\s+a\s+pontualidade|com\s+todo\s+o\s+método|com\s+todo\s+o\s+rigor|com\s+todo\s+o\s+critério|com\s+toda\s+a\s+cautela|com\s+toda\s+a\s+prudência|com\s+toda\s+a\s+sensatez|com\s+todo\s+o\s+equilíbrio|com\s+toda\s+a\s+ponderação|com\s+toda\s+a\s+tranquilidade|com\s+toda\s+a\s+responsabilidade|com\s+todo\s+o\s+compromisso|com\s+toda\s+a\s+aplicação|com\s+todo\s+o\s+primor|com\s+todo\s+o\s+esmero|com\s+toda\s+a\s+minúcia|de\s+maneira\s+detalhada|com\s+muito\s+detalhe|de\s+forma\s+detalhada|com\s+grande\s+detalhe|com\s+bastante\s+detalhe|com\s+todo\s+o\s+detalhe|de\s+maneira\s+serena|de\s+forma\s+leve|de\s+peito\s+tranquilo|com\s+a\s+alma\s+leve|de\s+coração\s+tranquilo|de\s+olhos\s+atentos|de\s+ouvidos\s+atentos|com\s+a\s+mente\s+serena|com\s+o\s+espírito\s+sereno|sem\s+qualquer\s+pressa|sem\s+qualquer\s+dúvida|com\s+toda\s+a\s+dedicação|com\s+muita\s+dedicação|com\s+bastante\s+zelo|com\s+grande\s+dedicação|de\s+forma\s+paciente|de\s+maneira\s+paciente|de\s+forma\s+atenta|de\s+peito\s+sereno|com\s+a\s+alma\s+tranquila|de\s+coração\s+sereno|de\s+sorriso\s+aberto|com\s+o\s+coração\s+leve|de\s+alma\s+tranquila|em\s+boa\s+hora|na\s+hora\s+exata|no\s+momento\s+exato|em\s+momento\s+oportuno|custe\s+o\s+que\s+custar|por\s+bem\s+ou\s+por\s+mal|de\s+uma\s+forma\s+ou\s+de\s+outra|querendo\s+ou\s+não|gostando\s+ou\s+não|de\s+bom\s+humor|de\s+mau\s+humor|em\s+alto\s+e\s+bom\s+som|a\s+plenos\s+pulmões|de\s+peito\s+aberto|de\s+coração\s+aberto|com\s+toda\s+a\s+calma|com\s+calma|com\s+paciência|com\s+cuidado|de\s+mãos\s+dadas|de\s+braços\s+abertos|de\s+cabeça\s+erguida|de\s+olhos\s+fechados|com\s+todo\s+o\s+respeito|com\s+toda\s+a\s+certeza|com\s+todo\s+o\s+carinho|com\s+todo\s+o\s+cuidado|a\s+passos\s+largos|em\s+ritmo\s+acelerado|sem\s+sombra\s+de\s+dúvida|sem\s+medo\s+de\s+errar|por\s+via\s+de\s+regra|em\s+linhas\s+gerais|de\s+um\s+modo\s+geral|a\s+bem\s+da\s+verdade|em\s+última\s+análise|ao\s+pé\s+da\s+letra|com\s+os\s+pés\s+no\s+chão|de\s+vez\s+em\s+quando|daqui\s+a\s+pouco|o\s+quanto\s+antes|de\s+novo|em\s+breve|sem\s+dúvida|com\s+certeza|mais\s+tarde|de\s+imediato|por\s+enquanto|às\s+vezes|em\s+seguida|de\s+repente|por\s+acaso|sem\s+falta|com\s+urgência|de\s+pressa|pela\s+manhã|pela\s+tarde|à\s+noite|logo\s+mais|a\s+qualquer\s+momento|a\s+todo\s+momento|a\s+qualquer\s+hora|em\s+algum\s+momento|em\s+outro\s+momento|em\s+pouco\s+tempo|dentro\s+em\s+pouco|em\s+instantes|por\s+ora|por\s+agora|neste\s+momento|nesse\s+momento|ao\s+mesmo\s+tempo|de\s+tempos\s+em\s+tempos|de\s+quando\s+em\s+quando|de\s+hora\s+em\s+hora|a\s+qualquer\s+instante|de\s+qualquer\s+forma|de\s+qualquer\s+jeito|por\s+via\s+das\s+dúvidas|antes\s+de\s+mais\s+nada|de\s+uma\s+vez|desde\s+já|a\s+partir\s+de\s+agora|daqui\s+em\s+diante|de\s+agora\s+em\s+diante|de\s+hoje\s+em\s+diante|em\s+primeiro\s+lugar|em\s+segundo\s+lugar|por\s+fim|ao\s+final|no\s+final|a\s+seguir|de\s+propósito|sem\s+querer|por\s+engano|em\s+silêncio|em\s+voz\s+alta|em\s+voz\s+baixa|de\s+bom\s+grado|a\s+contragosto|em\s+geral|em\s+particular|em\s+especial|de\s+qualquer\s+maneira|de\s+qualquer\s+modo|em\s+todo\s+caso|de\s+todo\s+modo|de\s+antemão|com\s+antecedência|em\s+cima\s+da\s+hora|de\s+última\s+hora|sem\s+demora|de\s+pronto|a\s+tempo|de\s+manhã|de\s+tarde|de\s+noite|de\s+madrugada|ao\s+amanhecer|ao\s+entardecer|ao\s+anoitecer|aos\s+poucos|pouco\s+a\s+pouco|passo\s+a\s+passo|mais\s+uma\s+vez|outra\s+vez|de\s+uma\s+só\s+vez|de\s+vez|a\s+sério|de\s+verdade|para\s+valer|por\s+descuido|por\s+distração|a\s+todo\s+custo|por\s+completo|por\s+inteiro|em\s+definitivo|a\s+longo\s+prazo|a\s+curto\s+prazo|a\s+médio\s+prazo|em\s+contrapartida|em\s+compensação|ao\s+contrário|a\s+princípio|em\s+princípio|a\s+rigor|em\s+tese|na\s+prática|no\s+fundo|por\s+sorte|por\s+azar|por\s+pouco|em\s+excesso|em\s+demasia|à\s+vontade|a\s+pedido|no\s+dia\s+seguinte|ao\s+cair\s+da\s+noite|de\s+toda\s+sorte|a\s+toda\s+hora|a\s+todo\s+instante|a\s+qualquer\s+custo|a\s+qualquer\s+preço|a\s+qualquer\s+tempo|em\s+qualquer\s+caso|em\s+hipótese\s+alguma|de\s+forma\s+alguma|de\s+jeito\s+nenhum|na\s+hora\s+certa|no\s+momento\s+certo|em\s+tempo\s+hábil|a\s+todo\s+vapor|a\s+toda\s+velocidade|fora\s+de\s+hora|a\s+seu\s+tempo|no\s+devido\s+tempo|ao\s+longo\s+do\s+tempo|dia\s+após\s+dia|dia\s+a\s+dia|hora\s+após\s+hora|de\s+dia\s+em\s+dia|de\s+mês\s+em\s+mês|vez\s+por\s+outra|uma\s+vez\s+ou\s+outra|muitas\s+vezes|em\s+tempo\s+real|a\s+qualquer\s+minuto|de\s+hora\s+marcada|em\s+cima\s+do\s+lance|de\s+última\s+hora|a\s+todo\s+tempo|o\s+tempo\s+todo|em\s+qualquer\s+momento|de\s+instante\s+em\s+instante|de\s+minuto\s+em\s+minuto|de\s+segundo\s+em\s+segundo|em\s+questão\s+de\s+minutos|em\s+questão\s+de\s+segundos|num\s+piscar\s+de\s+olhos|de\s+súbito|de\s+chofre|de\s+improviso|de\s+surpresa|sem\s+aviso|de\s+caso\s+pensado|lado\s+a\s+lado|cara\s+a\s+cara|frente\s+a\s+frente|em\s+conjunto|em\s+parceria|de\s+perto|[a-zà-öø-ÿ]+mente)\s+){0,2}(?:falar|conversar|comentar))(\s+(?:da|de|sobre\s+a|sobre)\s+)(clara)(?=\s+(?:(?:ontem|hoje|agora|cedo|depois|na|no|sobre|com|e|que)\b|amanhã(?![a-zà-öø-ÿ]))|[,.;!?]|\s*$)/gi,
    (_trecho, verbo: string, meio: string) => `${verbo}${meio}[nome removido]`,
  );
  out = out.replace(
    /\b(mencionei|mencionou|mencionaram|mencionarei|mencionará|mencionarão|mencionando|citei|citou|citaram|citarei|citará|citarão|citando|mencionamos|citamos|mencionaria|mencionaríamos|mencionariam|citaria|citaríamos|citariam|(?:vou|vai|vamos|vão|irei|irá|iremos|irão|iria|iríamos|iriam)\s+(?:(?:já|logo|ainda|também|só|apenas|agora|hoje|amanhã|depois|cedo|sempre|nunca|talvez|mesmo|sim|antes|ontem|anteontem|tarde|aqui|ali|lá|aí|cá|perto|longe|dentro|fora|adiante|atrás|assim|então|enfim|bem|muito|pouco|bastante|demais|quase|somente|inclusive|sobretudo|depressa|devagar|direto|quiçá|porventura|jamais|acaso|tampouco|sequer|aliás|ademais|outrossim|afinal|outrora|melhor|mais|menos|mal|pior|tanto|quanto|tão|quão|oxalá|todavia|contudo|entretanto|porém|portanto|pois|mormente|acolá|além|aquém|acima|abaixo|diante|defronte|detrás|algures|alhures|nenhures|deveras|assaz|mui|sobremaneira|sobremodo|debalde|decerto|não|nem|muitíssimo|pouquíssimo|cedíssimo|tardíssimo|destarte|dessarte|antanho|agorinha|cedinho|devagarinho|rapidinho|pertinho|rapidíssimo|pertíssimo|longíssimo|junto|online|breve|súbito|embora|afora|rápido|manso|quieto|sozinho|presencial|remoto|virtual|digital|híbrido|síncrono|assíncrono|lento|calmo|tranquilo|atento|discreto|sereno|alegre|focado|concentrado|motivado|animado|confiante|seguro|firme|gentil|cordial|disposto|decidido|empenhado|dedicado|comprometido|entusiasmado|preparado|interessado|empolgado|orgulhoso|agradecido|pontual|assíduo|aplicado|esforçado|caprichoso|zeloso|cuidadoso|atencioso|prestativo|solícito|diligente|metódico|organizado|proativo|colaborativo|participativo|receptivo|acolhedor|respeitoso|educado|prestável|comunicativo|tolerante|flexível|adaptável|resiliente|perseverante|determinado|corajoso|otimista|esperançoso|generoso|solidário|leal|fiel|honesto|íntegro|sincero|transparente|empático|compreensivo|diplomático|equilibrado|sensato|contagiante|inspirador|motivador|encorajador|incentivador|estimulante|revigorante|edificante|cativante|envolvente|fascinante|de\s+olhos\s+firmes|de\s+ouvidos\s+abertos|com\s+a\s+mente\s+leve|com\s+o\s+espírito\s+leve|sem\s+receio\s+nenhum|sem\s+temor\s+nenhum|com\s+toda\s+a\s+energia|com\s+muita\s+energia|com\s+bastante\s+energia|com\s+grande\s+energia|de\s+forma\s+enérgica|de\s+maneira\s+enérgica|de\s+forma\s+firme|de\s+forma\s+constante|de\s+forma\s+perseverante|de\s+forma\s+tenaz|de\s+forma\s+resoluta|de\s+maneira\s+determinada|com\s+muita\s+determinação|de\s+forma\s+determinada|com\s+grande\s+determinação|com\s+bastante\s+determinação|com\s+toda\s+a\s+determinação|de\s+maneira\s+empenhada|com\s+muito\s+empenho|de\s+forma\s+empenhada|com\s+bastante\s+empenho|de\s+maneira\s+esforçada|com\s+muito\s+esforço|de\s+forma\s+esforçada|com\s+grande\s+esforço|com\s+bastante\s+esforço|com\s+todo\s+o\s+esforço|de\s+maneira\s+apurada|com\s+muito\s+apuro|de\s+forma\s+apurada|com\s+grande\s+apuro|com\s+bastante\s+apuro|com\s+todo\s+o\s+apuro|de\s+maneira\s+requintada|com\s+muito\s+requinte|de\s+forma\s+requintada|com\s+grande\s+requinte|com\s+bastante\s+requinte|com\s+todo\s+o\s+requinte|de\s+maneira\s+fina|com\s+muita\s+fineza|de\s+forma\s+fina|com\s+grande\s+fineza|com\s+bastante\s+fineza|com\s+toda\s+a\s+fineza|de\s+maneira\s+sutil|de\s+maneira\s+elegante|de\s+maneira\s+distinta|de\s+maneira\s+sofisticada|de\s+maneira\s+refinada|de\s+maneira\s+polida|de\s+maneira\s+urbana|de\s+maneira\s+civilizada|de\s+maneira\s+graciosa|de\s+maneira\s+encantadora|de\s+maneira\s+carismática|de\s+maneira\s+magnética|de\s+maneira\s+fascinante|de\s+maneira\s+admirável|de\s+maneira\s+reverente|de\s+maneira\s+venerável|de\s+maneira\s+estimável|de\s+maneira\s+considerada|de\s+maneira\s+deferente|de\s+maneira\s+honrosa|com\s+muita\s+sutileza|com\s+muita\s+elegância|com\s+muita\s+distinção|com\s+muita\s+sofisticação|com\s+muito\s+refinamento|com\s+muita\s+polidez|com\s+muita\s+urbanidade|com\s+muita\s+civilidade|com\s+muita\s+graciosidade|com\s+muito\s+encantamento|com\s+muito\s+carisma|com\s+muito\s+magnetismo|com\s+muito\s+fascínio|com\s+muita\s+admiração|com\s+muita\s+reverência|com\s+muita\s+veneração|com\s+muita\s+estima|com\s+muita\s+consideração|com\s+muita\s+deferência|com\s+muita\s+honra|de\s+forma\s+sutil|de\s+forma\s+elegante|de\s+forma\s+distinta|de\s+forma\s+sofisticada|de\s+forma\s+refinada|de\s+forma\s+polida|de\s+forma\s+urbana|de\s+forma\s+civilizada|de\s+forma\s+graciosa|de\s+forma\s+encantadora|de\s+forma\s+carismática|de\s+forma\s+magnética|de\s+forma\s+fascinante|de\s+forma\s+admirável|de\s+forma\s+reverente|de\s+forma\s+venerável|de\s+forma\s+estimável|de\s+forma\s+considerada|de\s+forma\s+deferente|de\s+forma\s+honrosa|com\s+grande\s+sutileza|com\s+grande\s+elegância|com\s+grande\s+distinção|com\s+grande\s+sofisticação|com\s+grande\s+refinamento|com\s+grande\s+polidez|com\s+grande\s+urbanidade|com\s+grande\s+civilidade|com\s+grande\s+graciosidade|com\s+grande\s+encantamento|com\s+grande\s+carisma|com\s+grande\s+magnetismo|com\s+grande\s+fascínio|com\s+grande\s+admiração|com\s+grande\s+reverência|com\s+grande\s+veneração|com\s+grande\s+estima|com\s+grande\s+consideração|com\s+grande\s+deferência|com\s+grande\s+honra|com\s+bastante\s+sutileza|com\s+bastante\s+elegância|com\s+bastante\s+distinção|com\s+bastante\s+sofisticação|com\s+bastante\s+refinamento|com\s+bastante\s+polidez|com\s+bastante\s+urbanidade|com\s+bastante\s+civilidade|com\s+bastante\s+graciosidade|com\s+bastante\s+encantamento|com\s+bastante\s+carisma|com\s+bastante\s+magnetismo|com\s+bastante\s+fascínio|com\s+bastante\s+admiração|com\s+bastante\s+reverência|com\s+bastante\s+veneração|com\s+bastante\s+estima|com\s+bastante\s+consideração|com\s+bastante\s+deferência|com\s+bastante\s+honra|com\s+toda\s+a\s+sutileza|com\s+toda\s+a\s+elegância|com\s+toda\s+a\s+distinção|com\s+toda\s+a\s+sofisticação|com\s+todo\s+o\s+refinamento|com\s+toda\s+a\s+polidez|com\s+toda\s+a\s+urbanidade|com\s+toda\s+a\s+civilidade|com\s+toda\s+a\s+graciosidade|com\s+todo\s+o\s+encantamento|com\s+todo\s+o\s+carisma|com\s+todo\s+o\s+magnetismo|com\s+todo\s+o\s+fascínio|com\s+toda\s+a\s+admiração|com\s+toda\s+a\s+reverência|com\s+toda\s+a\s+veneração|com\s+toda\s+a\s+estima|com\s+toda\s+a\s+consideração|com\s+toda\s+a\s+deferência|com\s+toda\s+a\s+honra|de\s+coração\s+firme|de\s+sorriso\s+sereno|com\s+o\s+coração\s+firme|de\s+alma\s+firme|de\s+olhos\s+tranquilos|de\s+ouvidos\s+firmes|de\s+olhos\s+vivos|de\s+ouvidos\s+ligados|com\s+a\s+mente\s+focada|com\s+o\s+espírito\s+aberto|sem\s+receio\s+algum|sem\s+temor\s+algum|com\s+toda\s+a\s+disposição|com\s+muita\s+disposição|com\s+bastante\s+dedicação|com\s+grande\s+cuidado|de\s+forma\s+dedicada|de\s+maneira\s+dedicada|de\s+forma\s+cuidadosa|com\s+a\s+alma\s+serena|de\s+coração\s+disposto|de\s+sorriso\s+leve|com\s+o\s+coração\s+sereno|de\s+alma\s+serena|de\s+olhos\s+serenos|de\s+portas\s+abertas|de\s+coração\s+leve|de\s+alma\s+leve|com\s+a\s+cabeça\s+fria|com\s+o\s+coração\s+tranquilo|sem\s+pressa\s+nenhuma|sem\s+nenhuma\s+pressa|sob\s+hipótese\s+alguma|de\s+maneira\s+alguma|com\s+toda\s+a\s+atenção|com\s+muita\s+atenção|com\s+bastante\s+cuidado|com\s+todo\s+o\s+empenho|com\s+grande\s+empenho|de\s+forma\s+tranquila|de\s+forma\s+responsável|de\s+forma\s+comprometida|de\s+forma\s+aplicada|de\s+forma\s+primorosa|de\s+forma\s+esmerada|de\s+forma\s+minuciosa|de\s+maneira\s+tranquila|de\s+maneira\s+responsável|de\s+maneira\s+comprometida|de\s+maneira\s+aplicada|de\s+maneira\s+primorosa|de\s+maneira\s+esmerada|de\s+maneira\s+minuciosa|de\s+forma\s+calma|com\s+espírito\s+leve|de\s+peito\s+leve|de\s+braços\s+cruzados|de\s+olhos\s+bem\s+abertos|de\s+ouvidos\s+bem\s+abertos|com\s+a\s+mente\s+aberta|com\s+a\s+mente\s+tranquila|com\s+o\s+espírito\s+tranquilo|sem\s+pressa\s+alguma|sem\s+nenhuma\s+dúvida|com\s+toda\s+a\s+paciência|com\s+muita\s+paciência|com\s+bastante\s+atenção|com\s+todo\s+o\s+zelo|de\s+maneira\s+zelosa|com\s+muito\s+zelo|de\s+forma\s+zelosa|de\s+maneira\s+afincada|de\s+maneira\s+devotada|de\s+maneira\s+fervorosa|de\s+maneira\s+entusiasmada|de\s+maneira\s+animada|de\s+maneira\s+vigorosa|de\s+maneira\s+aguerrida|de\s+maneira\s+brava|de\s+maneira\s+corajosa|de\s+maneira\s+ousada|de\s+maneira\s+audaciosa|de\s+maneira\s+intrépida|de\s+maneira\s+destemida|de\s+maneira\s+firme|de\s+maneira\s+constante|de\s+maneira\s+perseverante|de\s+maneira\s+tenaz|de\s+maneira\s+resoluta|com\s+muito\s+afinco|com\s+muita\s+devoção|com\s+muito\s+fervor|com\s+muito\s+entusiasmo|com\s+muito\s+ânimo|com\s+muito\s+vigor|com\s+muita\s+garra|com\s+muita\s+bravura|com\s+muita\s+coragem|com\s+muita\s+ousadia|com\s+muita\s+audácia|com\s+muita\s+intrepidez|com\s+muito\s+destemor|com\s+muita\s+firmeza|com\s+muita\s+constância|com\s+muita\s+perseverança|com\s+muita\s+tenacidade|com\s+muita\s+resolução|de\s+forma\s+afincada|de\s+forma\s+devotada|de\s+forma\s+fervorosa|de\s+forma\s+entusiasmada|de\s+forma\s+animada|de\s+forma\s+vigorosa|de\s+forma\s+aguerrida|de\s+forma\s+brava|de\s+forma\s+corajosa|de\s+forma\s+ousada|de\s+forma\s+audaciosa|de\s+forma\s+intrépida|de\s+forma\s+destemida|com\s+grande\s+afinco|com\s+grande\s+devoção|com\s+grande\s+fervor|com\s+grande\s+entusiasmo|com\s+grande\s+ânimo|com\s+grande\s+vigor|com\s+grande\s+garra|com\s+grande\s+bravura|com\s+grande\s+coragem|com\s+grande\s+ousadia|com\s+grande\s+audácia|com\s+grande\s+intrepidez|com\s+grande\s+destemor|com\s+grande\s+firmeza|com\s+grande\s+constância|com\s+grande\s+perseverança|com\s+grande\s+tenacidade|com\s+grande\s+resolução|com\s+bastante\s+afinco|com\s+bastante\s+devoção|com\s+bastante\s+fervor|com\s+bastante\s+entusiasmo|com\s+bastante\s+ânimo|com\s+bastante\s+vigor|com\s+bastante\s+garra|com\s+bastante\s+bravura|com\s+bastante\s+coragem|com\s+bastante\s+ousadia|com\s+bastante\s+audácia|com\s+bastante\s+intrepidez|com\s+bastante\s+destemor|com\s+bastante\s+firmeza|com\s+bastante\s+constância|com\s+bastante\s+perseverança|com\s+bastante\s+tenacidade|com\s+bastante\s+resolução|com\s+todo\s+o\s+afinco|com\s+toda\s+a\s+devoção|com\s+todo\s+o\s+fervor|com\s+todo\s+o\s+entusiasmo|com\s+todo\s+o\s+ânimo|com\s+todo\s+o\s+vigor|com\s+toda\s+a\s+garra|com\s+toda\s+a\s+bravura|com\s+toda\s+a\s+coragem|com\s+toda\s+a\s+ousadia|com\s+toda\s+a\s+audácia|com\s+toda\s+a\s+intrepidez|com\s+todo\s+o\s+destemor|com\s+toda\s+a\s+firmeza|com\s+toda\s+a\s+constância|com\s+toda\s+a\s+perseverança|com\s+toda\s+a\s+tenacidade|com\s+toda\s+a\s+resolução|com\s+grande\s+zelo|de\s+forma\s+serena|com\s+o\s+coração\s+aberto|com\s+os\s+braços\s+abertos|com\s+muita\s+calma|com\s+bastante\s+calma|de\s+espírito\s+leve|sem\s+medo\s+nenhum|com\s+toda\s+a\s+confiança|com\s+muita\s+confiança|de\s+forma\s+confiante|com\s+toda\s+a\s+serenidade|de\s+boa\s+vontade|sem\s+medo\s+algum|com\s+muita\s+serenidade|de\s+maneira\s+leve|com\s+boa\s+vontade|com\s+muito\s+carinho|de\s+forma\s+carinhosa|com\s+toda\s+a\s+gentileza|de\s+forma\s+gentil|com\s+muita\s+gentileza|de\s+maneira\s+gentil|com\s+bastante\s+serenidade|com\s+bastante\s+carinho|de\s+maneira\s+carinhosa|com\s+muita\s+leveza|com\s+bastante\s+gentileza|com\s+muita\s+delicadeza|de\s+maneira\s+delicada|com\s+bastante\s+leveza|com\s+muita\s+ternura|de\s+maneira\s+terna|com\s+bastante\s+delicadeza|de\s+forma\s+delicada|com\s+bastante\s+ternura|de\s+forma\s+terna|com\s+muita\s+doçura|de\s+maneira\s+doce|com\s+bastante\s+doçura|de\s+forma\s+doce|com\s+muito\s+afeto|de\s+maneira\s+afetuosa|com\s+bastante\s+afeto|de\s+forma\s+afetuosa|com\s+todo\s+o\s+afeto|com\s+toda\s+a\s+doçura|com\s+grande\s+afeto|de\s+forma\s+afetiva|de\s+maneira\s+afetiva|com\s+grande\s+doçura|com\s+toda\s+a\s+ternura|com\s+grande\s+ternura|de\s+maneira\s+amorosa|com\s+muito\s+amor|de\s+forma\s+amorosa|com\s+grande\s+carinho|com\s+todo\s+o\s+amor|com\s+bastante\s+amor|com\s+grande\s+amor|com\s+toda\s+a\s+afeição|com\s+grande\s+afeição|com\s+muito\s+apreço|com\s+grande\s+apreço|de\s+maneira\s+calorosa|com\s+bastante\s+afeição|com\s+todo\s+o\s+apreço|com\s+bastante\s+apreço|de\s+forma\s+calorosa|de\s+maneira\s+acolhedora|com\s+muito\s+acolhimento|de\s+forma\s+acolhedora|com\s+grande\s+acolhimento|com\s+bastante\s+acolhimento|com\s+todo\s+o\s+acolhimento|de\s+maneira\s+receptiva|com\s+muita\s+receptividade|de\s+forma\s+receptiva|com\s+grande\s+receptividade|com\s+bastante\s+receptividade|com\s+toda\s+a\s+receptividade|de\s+maneira\s+hospitaleira|com\s+muita\s+hospitalidade|de\s+forma\s+hospitaleira|com\s+grande\s+hospitalidade|com\s+bastante\s+hospitalidade|com\s+toda\s+a\s+hospitalidade|de\s+maneira\s+cordial|com\s+muita\s+cordialidade|de\s+forma\s+cordial|com\s+grande\s+cordialidade|com\s+bastante\s+cordialidade|com\s+toda\s+a\s+cordialidade|de\s+maneira\s+amável|com\s+muita\s+amabilidade|de\s+forma\s+amável|com\s+grande\s+amabilidade|com\s+bastante\s+amabilidade|com\s+toda\s+a\s+amabilidade|de\s+maneira\s+simpática|de\s+maneira\s+afável|de\s+maneira\s+amigável|de\s+maneira\s+cortês|de\s+maneira\s+educada|de\s+maneira\s+generosa|de\s+maneira\s+bondosa|de\s+maneira\s+benevolente|de\s+maneira\s+altruísta|de\s+maneira\s+solidária|com\s+muita\s+simpatia|com\s+muita\s+afabilidade|com\s+muita\s+amigabilidade|com\s+muita\s+cortesia|com\s+muita\s+educação|com\s+muita\s+generosidade|com\s+muita\s+bondade|com\s+muita\s+benevolência|com\s+muito\s+altruísmo|com\s+muita\s+solidariedade|de\s+forma\s+simpática|de\s+forma\s+afável|de\s+forma\s+amigável|de\s+forma\s+cortês|de\s+forma\s+educada|de\s+forma\s+generosa|de\s+forma\s+bondosa|de\s+forma\s+benevolente|de\s+forma\s+altruísta|de\s+forma\s+solidária|com\s+grande\s+simpatia|com\s+grande\s+afabilidade|com\s+grande\s+amigabilidade|com\s+grande\s+cortesia|com\s+grande\s+educação|com\s+grande\s+generosidade|com\s+grande\s+bondade|com\s+grande\s+benevolência|com\s+grande\s+altruísmo|com\s+grande\s+solidariedade|com\s+bastante\s+simpatia|com\s+bastante\s+afabilidade|com\s+bastante\s+amigabilidade|com\s+bastante\s+cortesia|com\s+bastante\s+educação|com\s+bastante\s+generosidade|com\s+bastante\s+bondade|com\s+bastante\s+benevolência|com\s+bastante\s+altruísmo|com\s+bastante\s+solidariedade|com\s+toda\s+a\s+simpatia|com\s+toda\s+a\s+afabilidade|com\s+toda\s+a\s+amigabilidade|com\s+toda\s+a\s+cortesia|com\s+toda\s+a\s+educação|com\s+toda\s+a\s+generosidade|com\s+toda\s+a\s+bondade|com\s+toda\s+a\s+benevolência|com\s+todo\s+o\s+altruísmo|com\s+toda\s+a\s+solidariedade|de\s+maneira\s+prestativa|de\s+maneira\s+solícita|com\s+muita\s+prestatividade|com\s+muita\s+solicitude|de\s+forma\s+prestativa|de\s+forma\s+solícita|com\s+grande\s+prestatividade|com\s+grande\s+solicitude|com\s+bastante\s+prestatividade|com\s+bastante\s+solicitude|com\s+toda\s+a\s+prestatividade|com\s+toda\s+a\s+solicitude|de\s+maneira\s+diligente|com\s+muita\s+diligência|de\s+forma\s+diligente|com\s+grande\s+diligência|com\s+bastante\s+diligência|com\s+toda\s+a\s+diligência|de\s+maneira\s+caprichosa|de\s+maneira\s+organizada|de\s+maneira\s+pontual|de\s+maneira\s+metódica|de\s+maneira\s+rigorosa|de\s+maneira\s+criteriosa|de\s+maneira\s+cautelosa|de\s+maneira\s+prudente|de\s+maneira\s+sensata|de\s+maneira\s+equilibrada|de\s+maneira\s+ponderada|com\s+muito\s+capricho|com\s+muita\s+organização|com\s+muita\s+pontualidade|com\s+muito\s+método|com\s+muito\s+rigor|com\s+muito\s+critério|com\s+muita\s+cautela|com\s+muita\s+prudência|com\s+muita\s+sensatez|com\s+muito\s+equilíbrio|com\s+muita\s+ponderação|com\s+muita\s+tranquilidade|com\s+muita\s+responsabilidade|com\s+muito\s+compromisso|com\s+muita\s+aplicação|com\s+muito\s+primor|com\s+muito\s+esmero|com\s+muita\s+minúcia|de\s+forma\s+caprichosa|de\s+forma\s+organizada|de\s+forma\s+pontual|de\s+forma\s+metódica|de\s+forma\s+rigorosa|de\s+forma\s+criteriosa|de\s+forma\s+cautelosa|de\s+forma\s+prudente|de\s+forma\s+sensata|de\s+forma\s+equilibrada|de\s+forma\s+ponderada|com\s+grande\s+capricho|com\s+grande\s+organização|com\s+grande\s+pontualidade|com\s+grande\s+método|com\s+grande\s+rigor|com\s+grande\s+critério|com\s+grande\s+cautela|com\s+grande\s+prudência|com\s+grande\s+sensatez|com\s+grande\s+equilíbrio|com\s+grande\s+ponderação|com\s+grande\s+tranquilidade|com\s+grande\s+responsabilidade|com\s+grande\s+compromisso|com\s+grande\s+aplicação|com\s+grande\s+primor|com\s+grande\s+esmero|com\s+grande\s+minúcia|com\s+bastante\s+capricho|com\s+bastante\s+organização|com\s+bastante\s+pontualidade|com\s+bastante\s+método|com\s+bastante\s+rigor|com\s+bastante\s+critério|com\s+bastante\s+cautela|com\s+bastante\s+prudência|com\s+bastante\s+sensatez|com\s+bastante\s+equilíbrio|com\s+bastante\s+ponderação|com\s+bastante\s+tranquilidade|com\s+bastante\s+responsabilidade|com\s+bastante\s+compromisso|com\s+bastante\s+aplicação|com\s+bastante\s+primor|com\s+bastante\s+esmero|com\s+bastante\s+minúcia|com\s+todo\s+o\s+capricho|com\s+toda\s+a\s+organização|com\s+toda\s+a\s+pontualidade|com\s+todo\s+o\s+método|com\s+todo\s+o\s+rigor|com\s+todo\s+o\s+critério|com\s+toda\s+a\s+cautela|com\s+toda\s+a\s+prudência|com\s+toda\s+a\s+sensatez|com\s+todo\s+o\s+equilíbrio|com\s+toda\s+a\s+ponderação|com\s+toda\s+a\s+tranquilidade|com\s+toda\s+a\s+responsabilidade|com\s+todo\s+o\s+compromisso|com\s+toda\s+a\s+aplicação|com\s+todo\s+o\s+primor|com\s+todo\s+o\s+esmero|com\s+toda\s+a\s+minúcia|de\s+maneira\s+detalhada|com\s+muito\s+detalhe|de\s+forma\s+detalhada|com\s+grande\s+detalhe|com\s+bastante\s+detalhe|com\s+todo\s+o\s+detalhe|de\s+maneira\s+serena|de\s+forma\s+leve|de\s+peito\s+tranquilo|com\s+a\s+alma\s+leve|de\s+coração\s+tranquilo|de\s+olhos\s+atentos|de\s+ouvidos\s+atentos|com\s+a\s+mente\s+serena|com\s+o\s+espírito\s+sereno|sem\s+qualquer\s+pressa|sem\s+qualquer\s+dúvida|com\s+toda\s+a\s+dedicação|com\s+muita\s+dedicação|com\s+bastante\s+zelo|com\s+grande\s+dedicação|de\s+forma\s+paciente|de\s+maneira\s+paciente|de\s+forma\s+atenta|de\s+peito\s+sereno|com\s+a\s+alma\s+tranquila|de\s+coração\s+sereno|de\s+sorriso\s+aberto|com\s+o\s+coração\s+leve|de\s+alma\s+tranquila|em\s+boa\s+hora|na\s+hora\s+exata|no\s+momento\s+exato|em\s+momento\s+oportuno|custe\s+o\s+que\s+custar|por\s+bem\s+ou\s+por\s+mal|de\s+uma\s+forma\s+ou\s+de\s+outra|querendo\s+ou\s+não|gostando\s+ou\s+não|de\s+bom\s+humor|de\s+mau\s+humor|em\s+alto\s+e\s+bom\s+som|a\s+plenos\s+pulmões|de\s+peito\s+aberto|de\s+coração\s+aberto|com\s+toda\s+a\s+calma|com\s+calma|com\s+paciência|com\s+cuidado|de\s+mãos\s+dadas|de\s+braços\s+abertos|de\s+cabeça\s+erguida|de\s+olhos\s+fechados|com\s+todo\s+o\s+respeito|com\s+toda\s+a\s+certeza|com\s+todo\s+o\s+carinho|com\s+todo\s+o\s+cuidado|a\s+passos\s+largos|em\s+ritmo\s+acelerado|sem\s+sombra\s+de\s+dúvida|sem\s+medo\s+de\s+errar|por\s+via\s+de\s+regra|em\s+linhas\s+gerais|de\s+um\s+modo\s+geral|a\s+bem\s+da\s+verdade|em\s+última\s+análise|ao\s+pé\s+da\s+letra|com\s+os\s+pés\s+no\s+chão|de\s+vez\s+em\s+quando|daqui\s+a\s+pouco|o\s+quanto\s+antes|de\s+novo|em\s+breve|sem\s+dúvida|com\s+certeza|mais\s+tarde|de\s+imediato|por\s+enquanto|às\s+vezes|em\s+seguida|de\s+repente|por\s+acaso|sem\s+falta|com\s+urgência|de\s+pressa|pela\s+manhã|pela\s+tarde|à\s+noite|logo\s+mais|a\s+qualquer\s+momento|a\s+todo\s+momento|a\s+qualquer\s+hora|em\s+algum\s+momento|em\s+outro\s+momento|em\s+pouco\s+tempo|dentro\s+em\s+pouco|em\s+instantes|por\s+ora|por\s+agora|neste\s+momento|nesse\s+momento|ao\s+mesmo\s+tempo|de\s+tempos\s+em\s+tempos|de\s+quando\s+em\s+quando|de\s+hora\s+em\s+hora|a\s+qualquer\s+instante|de\s+qualquer\s+forma|de\s+qualquer\s+jeito|por\s+via\s+das\s+dúvidas|antes\s+de\s+mais\s+nada|de\s+uma\s+vez|desde\s+já|a\s+partir\s+de\s+agora|daqui\s+em\s+diante|de\s+agora\s+em\s+diante|de\s+hoje\s+em\s+diante|em\s+primeiro\s+lugar|em\s+segundo\s+lugar|por\s+fim|ao\s+final|no\s+final|a\s+seguir|de\s+propósito|sem\s+querer|por\s+engano|em\s+silêncio|em\s+voz\s+alta|em\s+voz\s+baixa|de\s+bom\s+grado|a\s+contragosto|em\s+geral|em\s+particular|em\s+especial|de\s+qualquer\s+maneira|de\s+qualquer\s+modo|em\s+todo\s+caso|de\s+todo\s+modo|de\s+antemão|com\s+antecedência|em\s+cima\s+da\s+hora|de\s+última\s+hora|sem\s+demora|de\s+pronto|a\s+tempo|de\s+manhã|de\s+tarde|de\s+noite|de\s+madrugada|ao\s+amanhecer|ao\s+entardecer|ao\s+anoitecer|aos\s+poucos|pouco\s+a\s+pouco|passo\s+a\s+passo|mais\s+uma\s+vez|outra\s+vez|de\s+uma\s+só\s+vez|de\s+vez|a\s+sério|de\s+verdade|para\s+valer|por\s+descuido|por\s+distração|a\s+todo\s+custo|por\s+completo|por\s+inteiro|em\s+definitivo|a\s+longo\s+prazo|a\s+curto\s+prazo|a\s+médio\s+prazo|em\s+contrapartida|em\s+compensação|ao\s+contrário|a\s+princípio|em\s+princípio|a\s+rigor|em\s+tese|na\s+prática|no\s+fundo|por\s+sorte|por\s+azar|por\s+pouco|em\s+excesso|em\s+demasia|à\s+vontade|a\s+pedido|no\s+dia\s+seguinte|ao\s+cair\s+da\s+noite|de\s+toda\s+sorte|a\s+toda\s+hora|a\s+todo\s+instante|a\s+qualquer\s+custo|a\s+qualquer\s+preço|a\s+qualquer\s+tempo|em\s+qualquer\s+caso|em\s+hipótese\s+alguma|de\s+forma\s+alguma|de\s+jeito\s+nenhum|na\s+hora\s+certa|no\s+momento\s+certo|em\s+tempo\s+hábil|a\s+todo\s+vapor|a\s+toda\s+velocidade|fora\s+de\s+hora|a\s+seu\s+tempo|no\s+devido\s+tempo|ao\s+longo\s+do\s+tempo|dia\s+após\s+dia|dia\s+a\s+dia|hora\s+após\s+hora|de\s+dia\s+em\s+dia|de\s+mês\s+em\s+mês|vez\s+por\s+outra|uma\s+vez\s+ou\s+outra|muitas\s+vezes|em\s+tempo\s+real|a\s+qualquer\s+minuto|de\s+hora\s+marcada|em\s+cima\s+do\s+lance|de\s+última\s+hora|a\s+todo\s+tempo|o\s+tempo\s+todo|em\s+qualquer\s+momento|de\s+instante\s+em\s+instante|de\s+minuto\s+em\s+minuto|de\s+segundo\s+em\s+segundo|em\s+questão\s+de\s+minutos|em\s+questão\s+de\s+segundos|num\s+piscar\s+de\s+olhos|de\s+súbito|de\s+chofre|de\s+improviso|de\s+surpresa|sem\s+aviso|de\s+caso\s+pensado|lado\s+a\s+lado|cara\s+a\s+cara|frente\s+a\s+frente|em\s+conjunto|em\s+parceria|de\s+perto|[a-zà-öø-ÿ]+mente)\s+){0,2}(?:mencionar|citar))(\s+(?:a\s+)?)(clara)(?=\s+(?:(?:ontem|hoje|agora|cedo|depois|na|no|sobre|com|e|que)\b|amanhã(?![a-zà-öø-ÿ]))|[,.;!?]|\s*$)/gi,
    (_trecho, verbo: string, meio: string) => `${verbo}${meio}[nome removido]`,
  );
  // Prenome ambíguo solto em contexto de escrita ("escrevi para a
  // clara", "mandei mensagem para a rosa", "respondi à clara",
  // "digitei/teclei no whatsapp para a esperança", "chamei no
  // whatsapp a rosa", "postei para a clara", "compartilhei com a
  // rosa", "publiquei para a clara", "encaminhei para a rosa",
  // "divulguei para a clara", "repassei para a rosa",
  // "anunciei para a clara", "transmiti para a rosa",
  // "comuniquei para a clara", "notifiquei a rosa",
  // "avisei mensagem pra rosa", "alertou a rosa",
  // "sinalizei para a clara", "comunicou a rosa",
  // "informei para a clara", "notificou a rosa",
  // "relatei para a clara", "participou a rosa",
  // "descrevi para a clara", "narraram a rosa",
  // "expliquei para a clara", "contaram a rosa",
  // "demonstrei para a clara", "apresentaram a rosa",
  // "mostrei para a clara", "exibiram a rosa",
  // "entreguei para a clara", "entregaram a rosa",
  // "encaminhou para a clara", "encaminharam a rosa",
  // "repassou para a clara", "repassaram a rosa",
  // "postou para a clara", "postaram a rosa",
  // "publicou para a clara", "publicaram a rosa",
  // "divulgou para a clara", "divulgaram a rosa",
  // "anunciou para a clara", "anunciaram a rosa",
  // "avisaram para a clara", "avisaram a rosa",
  // plurais correlatos dos demais verbos listados —
  // "escreveram/mandaram/enviaram/responderam/retornaram/
  // digitaram/teclaram/transmitiram/comunicaram/notificaram/
  // alertaram/sinalizaram/informaram/relataram/participaram/
  // descreveram/explicaram para a clara", "compartilharam com
  // a rosa", "chamaram no whatsapp a rosa",
  // terceira pessoa dos demais verbos listados —
  // "escreveu/mandou/enviou/respondeu/retornou/digitou/
  // teclou/transmitiu para a clara", "compartilhou com
  // a rosa", "chamou no whatsapp a rosa",
  // futuro/gerúndio, futuro perifrástico (vou/vai/vamos/vão e
  // auxiliar futuro irei/irá/iremos/irão + infinitivo), condicional
  // perifrástico (iria/iríamos/iriam + infinitivo), ambos com
  // advérbio/locução adverbial intercalados opcionais entre
  // auxiliar e infinitivo — "vou já escrever", "irá logo
  // mandar", "vão também falar", "iria já escrever",
  // "vou de novo escrever", "vai em breve mandar",
  // "irão de vez em quando avisar",
  // "vou a qualquer momento escrever", "vai de qualquer forma
  // perguntar", "vou antes escrever", "vai somente digitar",
  // "irão direto enviar", "vou desde já escrever", "vai de
  // propósito compartilhar", "iria em silêncio falar",
  // "vou jamais escrever", "vai acaso mandar", "irão tampouco
  // enviar", "iria afinal transmitir", "vou de antemão escrever",
  // "vai sem demora mandar", "irão de manhã enviar", "iria aos
  // poucos falar", "vou deveras escrever", "vai assaz mandar",
  // "irão mui enviar", "iria decerto transmitir",
  // "vou a todo custo escrever", "vai por completo mandar",
  // "irão em definitivo enviar", "iria na prática transmitir",
  // "vou destarte escrever", "vai dessarte mandar", "irão antanho
  // enviar", "iria agorinha transmitir", "vou a toda hora
  // escrever", "vai a todo instante mandar", "irão a qualquer
  // custo enviar", "iria fora de hora transmitir"),
  // condicional e 1ª pessoa do plural
  // (presente/passado, mesma forma)
  // dos verbos listados —
  // "escreverei/mandará/enviarão/digitando/escreveria/escrevemos para a clara
  // amanhã/depois", "compartilhando com a rosa",
  // "chamará no whatsapp a rosa"; fecho ganha amanhã/depois,
  // com amanhã fora do \b — ã é non-word sem flag u):
  // destinatário de mensagem/chamada/postagem por canal
  // só pode ser pessoa. Mesmo fecho temporal/preposicional da
  // interação — "enviei a clara explicação" e abstrato com
  // complemento seguem preservados.
  out = out.replace(
    /\b(escrevi|escreveu|escreveram|escreverei|escreverá|escreverão|escrevendo|mandei|mandou|mandaram|mandarei|mandará|mandarão|mandando|enviei|enviou|enviaram|enviarei|enviará|enviarão|enviando|respondi|respondeu|responderam|responderei|responderá|responderão|respondendo|retornei|retornou|retornaram|retornarei|retornará|retornarão|retornando|digitei|digitou|digitaram|digitarei|digitará|digitarão|digitando|teclei|teclou|teclaram|teclarei|teclará|teclarão|teclando|postei|postou|postaram|postarei|postará|postarão|postando|publiquei|publicou|publicaram|publicarei|publicará|publicarão|publicando|encaminhei|encaminhou|encaminharam|encaminharei|encaminhará|encaminharão|encaminhando|divulguei|divulgou|divulgaram|divulgarei|divulgará|divulgarão|divulgando|repassei|repassou|repassaram|repassarei|repassará|repassarão|repassando|anunciei|anunciou|anunciaram|anunciarei|anunciará|anunciarão|anunciando|transmiti|transmitiu|transmitiram|transmitirei|transmitirá|transmitirão|transmitindo|comuniquei|comunicou|comunicaram|comunicarei|comunicará|comunicarão|comunicando|notifiquei|notificou|notificaram|notificarei|notificará|notificarão|notificando|avisei|avisou|avisarei|avisará|avisarão|avisando|avisaram|alertei|alertou|alertaram|alertarei|alertará|alertarão|alertando|sinalizei|sinalizou|sinalizaram|sinalizarei|sinalizará|sinalizarão|sinalizando|informei|informou|informarei|informará|informarão|informando|informaram|relatei|relatou|relataram|relatarei|relatará|relatarão|relatando|participei|participou|participaram|participarei|participará|participarão|participando|descrevi|descreveu|descreveram|descreverei|descreverá|descreverão|descrevendo|narrei|narrou|narraram|narrarei|narrará|narrarão|narrando|expliquei|explicou|explicaram|explicarei|explicará|explicarão|explicando|contei|contou|contaram|contarei|contará|contarão|contando|demonstrei|demonstrou|demonstraram|demonstrarei|demonstrará|demonstrarão|demonstrando|apresentei|apresentou|apresentaram|apresentarei|apresentará|apresentarão|apresentando|mostrei|mostrou|mostraram|mostrarei|mostrará|mostrarão|mostrando|exibi|exibiu|exibiram|exibirei|exibirá|exibirão|exibindo|entreguei|entregou|entregaram|entregarei|entregará|entregarão|entregando|escrevemos|mandamos|enviamos|respondemos|retornamos|digitamos|teclamos|postamos|publicamos|encaminhamos|divulgamos|repassamos|anunciamos|transmitimos|comunicamos|notificamos|avisamos|alertamos|sinalizamos|informamos|relatamos|participamos|descrevemos|narramos|explicamos|contamos|demonstramos|apresentamos|mostramos|exibimos|entregamos|escreveria|escreveríamos|escreveriam|mandaria|mandaríamos|mandariam|enviaria|enviaríamos|enviariam|responderia|responderíamos|responderiam|retornaria|retornaríamos|retornariam|digitaria|digitaríamos|digitariam|teclaria|teclaríamos|teclariam|postaria|postaríamos|postariam|publicaria|publicaríamos|publicariam|encaminharia|encaminharíamos|encaminhariam|divulgaria|divulgaríamos|divulgariam|repassaria|repassaríamos|repassariam|anunciaria|anunciaríamos|anunciariam|transmitiria|transmitiríamos|transmitiriam|comunicaria|comunicaríamos|comunicariam|notificaria|notificaríamos|notificariam|avisaria|avisaríamos|avisariam|alertaria|alertaríamos|alertariam|sinalizaria|sinalizaríamos|sinalizariam|informaria|informaríamos|informariam|relataria|relataríamos|relatariam|participaria|participaríamos|participariam|descreveria|descreveríamos|descreveriam|narraria|narraríamos|narrariam|explicaria|explicaríamos|explicariam|contaria|contaríamos|contariam|demonstraria|demonstraríamos|demonstrariam|apresentaria|apresentaríamos|apresentariam|mostraria|mostraríamos|mostrariam|exibiria|exibiríamos|exibiriam|entregaria|entregaríamos|entregariam|(?:vou|vai|vamos|vão|irei|irá|iremos|irão|iria|iríamos|iriam)\s+(?:(?:já|logo|ainda|também|só|apenas|agora|hoje|amanhã|depois|cedo|sempre|nunca|talvez|mesmo|sim|antes|ontem|anteontem|tarde|aqui|ali|lá|aí|cá|perto|longe|dentro|fora|adiante|atrás|assim|então|enfim|bem|muito|pouco|bastante|demais|quase|somente|inclusive|sobretudo|depressa|devagar|direto|quiçá|porventura|jamais|acaso|tampouco|sequer|aliás|ademais|outrossim|afinal|outrora|melhor|mais|menos|mal|pior|tanto|quanto|tão|quão|oxalá|todavia|contudo|entretanto|porém|portanto|pois|mormente|acolá|além|aquém|acima|abaixo|diante|defronte|detrás|algures|alhures|nenhures|deveras|assaz|mui|sobremaneira|sobremodo|debalde|decerto|não|nem|muitíssimo|pouquíssimo|cedíssimo|tardíssimo|destarte|dessarte|antanho|agorinha|cedinho|devagarinho|rapidinho|pertinho|rapidíssimo|pertíssimo|longíssimo|junto|online|breve|súbito|embora|afora|rápido|manso|quieto|sozinho|presencial|remoto|virtual|digital|híbrido|síncrono|assíncrono|lento|calmo|tranquilo|atento|discreto|sereno|alegre|focado|concentrado|motivado|animado|confiante|seguro|firme|gentil|cordial|disposto|decidido|empenhado|dedicado|comprometido|entusiasmado|preparado|interessado|empolgado|orgulhoso|agradecido|pontual|assíduo|aplicado|esforçado|caprichoso|zeloso|cuidadoso|atencioso|prestativo|solícito|diligente|metódico|organizado|proativo|colaborativo|participativo|receptivo|acolhedor|respeitoso|educado|prestável|comunicativo|tolerante|flexível|adaptável|resiliente|perseverante|determinado|corajoso|otimista|esperançoso|generoso|solidário|leal|fiel|honesto|íntegro|sincero|transparente|empático|compreensivo|diplomático|equilibrado|sensato|contagiante|inspirador|motivador|encorajador|incentivador|estimulante|revigorante|edificante|cativante|envolvente|fascinante|de\s+olhos\s+firmes|de\s+ouvidos\s+abertos|com\s+a\s+mente\s+leve|com\s+o\s+espírito\s+leve|sem\s+receio\s+nenhum|sem\s+temor\s+nenhum|com\s+toda\s+a\s+energia|com\s+muita\s+energia|com\s+bastante\s+energia|com\s+grande\s+energia|de\s+forma\s+enérgica|de\s+maneira\s+enérgica|de\s+forma\s+firme|de\s+forma\s+constante|de\s+forma\s+perseverante|de\s+forma\s+tenaz|de\s+forma\s+resoluta|de\s+maneira\s+determinada|com\s+muita\s+determinação|de\s+forma\s+determinada|com\s+grande\s+determinação|com\s+bastante\s+determinação|com\s+toda\s+a\s+determinação|de\s+maneira\s+empenhada|com\s+muito\s+empenho|de\s+forma\s+empenhada|com\s+bastante\s+empenho|de\s+maneira\s+esforçada|com\s+muito\s+esforço|de\s+forma\s+esforçada|com\s+grande\s+esforço|com\s+bastante\s+esforço|com\s+todo\s+o\s+esforço|de\s+maneira\s+apurada|com\s+muito\s+apuro|de\s+forma\s+apurada|com\s+grande\s+apuro|com\s+bastante\s+apuro|com\s+todo\s+o\s+apuro|de\s+maneira\s+requintada|com\s+muito\s+requinte|de\s+forma\s+requintada|com\s+grande\s+requinte|com\s+bastante\s+requinte|com\s+todo\s+o\s+requinte|de\s+maneira\s+fina|com\s+muita\s+fineza|de\s+forma\s+fina|com\s+grande\s+fineza|com\s+bastante\s+fineza|com\s+toda\s+a\s+fineza|de\s+maneira\s+sutil|de\s+maneira\s+elegante|de\s+maneira\s+distinta|de\s+maneira\s+sofisticada|de\s+maneira\s+refinada|de\s+maneira\s+polida|de\s+maneira\s+urbana|de\s+maneira\s+civilizada|de\s+maneira\s+graciosa|de\s+maneira\s+encantadora|de\s+maneira\s+carismática|de\s+maneira\s+magnética|de\s+maneira\s+fascinante|de\s+maneira\s+admirável|de\s+maneira\s+reverente|de\s+maneira\s+venerável|de\s+maneira\s+estimável|de\s+maneira\s+considerada|de\s+maneira\s+deferente|de\s+maneira\s+honrosa|com\s+muita\s+sutileza|com\s+muita\s+elegância|com\s+muita\s+distinção|com\s+muita\s+sofisticação|com\s+muito\s+refinamento|com\s+muita\s+polidez|com\s+muita\s+urbanidade|com\s+muita\s+civilidade|com\s+muita\s+graciosidade|com\s+muito\s+encantamento|com\s+muito\s+carisma|com\s+muito\s+magnetismo|com\s+muito\s+fascínio|com\s+muita\s+admiração|com\s+muita\s+reverência|com\s+muita\s+veneração|com\s+muita\s+estima|com\s+muita\s+consideração|com\s+muita\s+deferência|com\s+muita\s+honra|de\s+forma\s+sutil|de\s+forma\s+elegante|de\s+forma\s+distinta|de\s+forma\s+sofisticada|de\s+forma\s+refinada|de\s+forma\s+polida|de\s+forma\s+urbana|de\s+forma\s+civilizada|de\s+forma\s+graciosa|de\s+forma\s+encantadora|de\s+forma\s+carismática|de\s+forma\s+magnética|de\s+forma\s+fascinante|de\s+forma\s+admirável|de\s+forma\s+reverente|de\s+forma\s+venerável|de\s+forma\s+estimável|de\s+forma\s+considerada|de\s+forma\s+deferente|de\s+forma\s+honrosa|com\s+grande\s+sutileza|com\s+grande\s+elegância|com\s+grande\s+distinção|com\s+grande\s+sofisticação|com\s+grande\s+refinamento|com\s+grande\s+polidez|com\s+grande\s+urbanidade|com\s+grande\s+civilidade|com\s+grande\s+graciosidade|com\s+grande\s+encantamento|com\s+grande\s+carisma|com\s+grande\s+magnetismo|com\s+grande\s+fascínio|com\s+grande\s+admiração|com\s+grande\s+reverência|com\s+grande\s+veneração|com\s+grande\s+estima|com\s+grande\s+consideração|com\s+grande\s+deferência|com\s+grande\s+honra|com\s+bastante\s+sutileza|com\s+bastante\s+elegância|com\s+bastante\s+distinção|com\s+bastante\s+sofisticação|com\s+bastante\s+refinamento|com\s+bastante\s+polidez|com\s+bastante\s+urbanidade|com\s+bastante\s+civilidade|com\s+bastante\s+graciosidade|com\s+bastante\s+encantamento|com\s+bastante\s+carisma|com\s+bastante\s+magnetismo|com\s+bastante\s+fascínio|com\s+bastante\s+admiração|com\s+bastante\s+reverência|com\s+bastante\s+veneração|com\s+bastante\s+estima|com\s+bastante\s+consideração|com\s+bastante\s+deferência|com\s+bastante\s+honra|com\s+toda\s+a\s+sutileza|com\s+toda\s+a\s+elegância|com\s+toda\s+a\s+distinção|com\s+toda\s+a\s+sofisticação|com\s+todo\s+o\s+refinamento|com\s+toda\s+a\s+polidez|com\s+toda\s+a\s+urbanidade|com\s+toda\s+a\s+civilidade|com\s+toda\s+a\s+graciosidade|com\s+todo\s+o\s+encantamento|com\s+todo\s+o\s+carisma|com\s+todo\s+o\s+magnetismo|com\s+todo\s+o\s+fascínio|com\s+toda\s+a\s+admiração|com\s+toda\s+a\s+reverência|com\s+toda\s+a\s+veneração|com\s+toda\s+a\s+estima|com\s+toda\s+a\s+consideração|com\s+toda\s+a\s+deferência|com\s+toda\s+a\s+honra|de\s+coração\s+firme|de\s+sorriso\s+sereno|com\s+o\s+coração\s+firme|de\s+alma\s+firme|de\s+olhos\s+tranquilos|de\s+ouvidos\s+firmes|de\s+olhos\s+vivos|de\s+ouvidos\s+ligados|com\s+a\s+mente\s+focada|com\s+o\s+espírito\s+aberto|sem\s+receio\s+algum|sem\s+temor\s+algum|com\s+toda\s+a\s+disposição|com\s+muita\s+disposição|com\s+bastante\s+dedicação|com\s+grande\s+cuidado|de\s+forma\s+dedicada|de\s+maneira\s+dedicada|de\s+forma\s+cuidadosa|com\s+a\s+alma\s+serena|de\s+coração\s+disposto|de\s+sorriso\s+leve|com\s+o\s+coração\s+sereno|de\s+alma\s+serena|de\s+olhos\s+serenos|de\s+portas\s+abertas|de\s+coração\s+leve|de\s+alma\s+leve|com\s+a\s+cabeça\s+fria|com\s+o\s+coração\s+tranquilo|sem\s+pressa\s+nenhuma|sem\s+nenhuma\s+pressa|sob\s+hipótese\s+alguma|de\s+maneira\s+alguma|com\s+toda\s+a\s+atenção|com\s+muita\s+atenção|com\s+bastante\s+cuidado|com\s+todo\s+o\s+empenho|com\s+grande\s+empenho|de\s+forma\s+tranquila|de\s+forma\s+responsável|de\s+forma\s+comprometida|de\s+forma\s+aplicada|de\s+forma\s+primorosa|de\s+forma\s+esmerada|de\s+forma\s+minuciosa|de\s+maneira\s+tranquila|de\s+maneira\s+responsável|de\s+maneira\s+comprometida|de\s+maneira\s+aplicada|de\s+maneira\s+primorosa|de\s+maneira\s+esmerada|de\s+maneira\s+minuciosa|de\s+forma\s+calma|com\s+espírito\s+leve|de\s+peito\s+leve|de\s+braços\s+cruzados|de\s+olhos\s+bem\s+abertos|de\s+ouvidos\s+bem\s+abertos|com\s+a\s+mente\s+aberta|com\s+a\s+mente\s+tranquila|com\s+o\s+espírito\s+tranquilo|sem\s+pressa\s+alguma|sem\s+nenhuma\s+dúvida|com\s+toda\s+a\s+paciência|com\s+muita\s+paciência|com\s+bastante\s+atenção|com\s+todo\s+o\s+zelo|de\s+maneira\s+zelosa|com\s+muito\s+zelo|de\s+forma\s+zelosa|de\s+maneira\s+afincada|de\s+maneira\s+devotada|de\s+maneira\s+fervorosa|de\s+maneira\s+entusiasmada|de\s+maneira\s+animada|de\s+maneira\s+vigorosa|de\s+maneira\s+aguerrida|de\s+maneira\s+brava|de\s+maneira\s+corajosa|de\s+maneira\s+ousada|de\s+maneira\s+audaciosa|de\s+maneira\s+intrépida|de\s+maneira\s+destemida|de\s+maneira\s+firme|de\s+maneira\s+constante|de\s+maneira\s+perseverante|de\s+maneira\s+tenaz|de\s+maneira\s+resoluta|com\s+muito\s+afinco|com\s+muita\s+devoção|com\s+muito\s+fervor|com\s+muito\s+entusiasmo|com\s+muito\s+ânimo|com\s+muito\s+vigor|com\s+muita\s+garra|com\s+muita\s+bravura|com\s+muita\s+coragem|com\s+muita\s+ousadia|com\s+muita\s+audácia|com\s+muita\s+intrepidez|com\s+muito\s+destemor|com\s+muita\s+firmeza|com\s+muita\s+constância|com\s+muita\s+perseverança|com\s+muita\s+tenacidade|com\s+muita\s+resolução|de\s+forma\s+afincada|de\s+forma\s+devotada|de\s+forma\s+fervorosa|de\s+forma\s+entusiasmada|de\s+forma\s+animada|de\s+forma\s+vigorosa|de\s+forma\s+aguerrida|de\s+forma\s+brava|de\s+forma\s+corajosa|de\s+forma\s+ousada|de\s+forma\s+audaciosa|de\s+forma\s+intrépida|de\s+forma\s+destemida|com\s+grande\s+afinco|com\s+grande\s+devoção|com\s+grande\s+fervor|com\s+grande\s+entusiasmo|com\s+grande\s+ânimo|com\s+grande\s+vigor|com\s+grande\s+garra|com\s+grande\s+bravura|com\s+grande\s+coragem|com\s+grande\s+ousadia|com\s+grande\s+audácia|com\s+grande\s+intrepidez|com\s+grande\s+destemor|com\s+grande\s+firmeza|com\s+grande\s+constância|com\s+grande\s+perseverança|com\s+grande\s+tenacidade|com\s+grande\s+resolução|com\s+bastante\s+afinco|com\s+bastante\s+devoção|com\s+bastante\s+fervor|com\s+bastante\s+entusiasmo|com\s+bastante\s+ânimo|com\s+bastante\s+vigor|com\s+bastante\s+garra|com\s+bastante\s+bravura|com\s+bastante\s+coragem|com\s+bastante\s+ousadia|com\s+bastante\s+audácia|com\s+bastante\s+intrepidez|com\s+bastante\s+destemor|com\s+bastante\s+firmeza|com\s+bastante\s+constância|com\s+bastante\s+perseverança|com\s+bastante\s+tenacidade|com\s+bastante\s+resolução|com\s+todo\s+o\s+afinco|com\s+toda\s+a\s+devoção|com\s+todo\s+o\s+fervor|com\s+todo\s+o\s+entusiasmo|com\s+todo\s+o\s+ânimo|com\s+todo\s+o\s+vigor|com\s+toda\s+a\s+garra|com\s+toda\s+a\s+bravura|com\s+toda\s+a\s+coragem|com\s+toda\s+a\s+ousadia|com\s+toda\s+a\s+audácia|com\s+toda\s+a\s+intrepidez|com\s+todo\s+o\s+destemor|com\s+toda\s+a\s+firmeza|com\s+toda\s+a\s+constância|com\s+toda\s+a\s+perseverança|com\s+toda\s+a\s+tenacidade|com\s+toda\s+a\s+resolução|com\s+grande\s+zelo|de\s+forma\s+serena|com\s+o\s+coração\s+aberto|com\s+os\s+braços\s+abertos|com\s+muita\s+calma|com\s+bastante\s+calma|de\s+espírito\s+leve|sem\s+medo\s+nenhum|com\s+toda\s+a\s+confiança|com\s+muita\s+confiança|de\s+forma\s+confiante|com\s+toda\s+a\s+serenidade|de\s+boa\s+vontade|sem\s+medo\s+algum|com\s+muita\s+serenidade|de\s+maneira\s+leve|com\s+boa\s+vontade|com\s+muito\s+carinho|de\s+forma\s+carinhosa|com\s+toda\s+a\s+gentileza|de\s+forma\s+gentil|com\s+muita\s+gentileza|de\s+maneira\s+gentil|com\s+bastante\s+serenidade|com\s+bastante\s+carinho|de\s+maneira\s+carinhosa|com\s+muita\s+leveza|com\s+bastante\s+gentileza|com\s+muita\s+delicadeza|de\s+maneira\s+delicada|com\s+bastante\s+leveza|com\s+muita\s+ternura|de\s+maneira\s+terna|com\s+bastante\s+delicadeza|de\s+forma\s+delicada|com\s+bastante\s+ternura|de\s+forma\s+terna|com\s+muita\s+doçura|de\s+maneira\s+doce|com\s+bastante\s+doçura|de\s+forma\s+doce|com\s+muito\s+afeto|de\s+maneira\s+afetuosa|com\s+bastante\s+afeto|de\s+forma\s+afetuosa|com\s+todo\s+o\s+afeto|com\s+toda\s+a\s+doçura|com\s+grande\s+afeto|de\s+forma\s+afetiva|de\s+maneira\s+afetiva|com\s+grande\s+doçura|com\s+toda\s+a\s+ternura|com\s+grande\s+ternura|de\s+maneira\s+amorosa|com\s+muito\s+amor|de\s+forma\s+amorosa|com\s+grande\s+carinho|com\s+todo\s+o\s+amor|com\s+bastante\s+amor|com\s+grande\s+amor|com\s+toda\s+a\s+afeição|com\s+grande\s+afeição|com\s+muito\s+apreço|com\s+grande\s+apreço|de\s+maneira\s+calorosa|com\s+bastante\s+afeição|com\s+todo\s+o\s+apreço|com\s+bastante\s+apreço|de\s+forma\s+calorosa|de\s+maneira\s+acolhedora|com\s+muito\s+acolhimento|de\s+forma\s+acolhedora|com\s+grande\s+acolhimento|com\s+bastante\s+acolhimento|com\s+todo\s+o\s+acolhimento|de\s+maneira\s+receptiva|com\s+muita\s+receptividade|de\s+forma\s+receptiva|com\s+grande\s+receptividade|com\s+bastante\s+receptividade|com\s+toda\s+a\s+receptividade|de\s+maneira\s+hospitaleira|com\s+muita\s+hospitalidade|de\s+forma\s+hospitaleira|com\s+grande\s+hospitalidade|com\s+bastante\s+hospitalidade|com\s+toda\s+a\s+hospitalidade|de\s+maneira\s+cordial|com\s+muita\s+cordialidade|de\s+forma\s+cordial|com\s+grande\s+cordialidade|com\s+bastante\s+cordialidade|com\s+toda\s+a\s+cordialidade|de\s+maneira\s+amável|com\s+muita\s+amabilidade|de\s+forma\s+amável|com\s+grande\s+amabilidade|com\s+bastante\s+amabilidade|com\s+toda\s+a\s+amabilidade|de\s+maneira\s+simpática|de\s+maneira\s+afável|de\s+maneira\s+amigável|de\s+maneira\s+cortês|de\s+maneira\s+educada|de\s+maneira\s+generosa|de\s+maneira\s+bondosa|de\s+maneira\s+benevolente|de\s+maneira\s+altruísta|de\s+maneira\s+solidária|com\s+muita\s+simpatia|com\s+muita\s+afabilidade|com\s+muita\s+amigabilidade|com\s+muita\s+cortesia|com\s+muita\s+educação|com\s+muita\s+generosidade|com\s+muita\s+bondade|com\s+muita\s+benevolência|com\s+muito\s+altruísmo|com\s+muita\s+solidariedade|de\s+forma\s+simpática|de\s+forma\s+afável|de\s+forma\s+amigável|de\s+forma\s+cortês|de\s+forma\s+educada|de\s+forma\s+generosa|de\s+forma\s+bondosa|de\s+forma\s+benevolente|de\s+forma\s+altruísta|de\s+forma\s+solidária|com\s+grande\s+simpatia|com\s+grande\s+afabilidade|com\s+grande\s+amigabilidade|com\s+grande\s+cortesia|com\s+grande\s+educação|com\s+grande\s+generosidade|com\s+grande\s+bondade|com\s+grande\s+benevolência|com\s+grande\s+altruísmo|com\s+grande\s+solidariedade|com\s+bastante\s+simpatia|com\s+bastante\s+afabilidade|com\s+bastante\s+amigabilidade|com\s+bastante\s+cortesia|com\s+bastante\s+educação|com\s+bastante\s+generosidade|com\s+bastante\s+bondade|com\s+bastante\s+benevolência|com\s+bastante\s+altruísmo|com\s+bastante\s+solidariedade|com\s+toda\s+a\s+simpatia|com\s+toda\s+a\s+afabilidade|com\s+toda\s+a\s+amigabilidade|com\s+toda\s+a\s+cortesia|com\s+toda\s+a\s+educação|com\s+toda\s+a\s+generosidade|com\s+toda\s+a\s+bondade|com\s+toda\s+a\s+benevolência|com\s+todo\s+o\s+altruísmo|com\s+toda\s+a\s+solidariedade|de\s+maneira\s+prestativa|de\s+maneira\s+solícita|com\s+muita\s+prestatividade|com\s+muita\s+solicitude|de\s+forma\s+prestativa|de\s+forma\s+solícita|com\s+grande\s+prestatividade|com\s+grande\s+solicitude|com\s+bastante\s+prestatividade|com\s+bastante\s+solicitude|com\s+toda\s+a\s+prestatividade|com\s+toda\s+a\s+solicitude|de\s+maneira\s+diligente|com\s+muita\s+diligência|de\s+forma\s+diligente|com\s+grande\s+diligência|com\s+bastante\s+diligência|com\s+toda\s+a\s+diligência|de\s+maneira\s+caprichosa|de\s+maneira\s+organizada|de\s+maneira\s+pontual|de\s+maneira\s+metódica|de\s+maneira\s+rigorosa|de\s+maneira\s+criteriosa|de\s+maneira\s+cautelosa|de\s+maneira\s+prudente|de\s+maneira\s+sensata|de\s+maneira\s+equilibrada|de\s+maneira\s+ponderada|com\s+muito\s+capricho|com\s+muita\s+organização|com\s+muita\s+pontualidade|com\s+muito\s+método|com\s+muito\s+rigor|com\s+muito\s+critério|com\s+muita\s+cautela|com\s+muita\s+prudência|com\s+muita\s+sensatez|com\s+muito\s+equilíbrio|com\s+muita\s+ponderação|com\s+muita\s+tranquilidade|com\s+muita\s+responsabilidade|com\s+muito\s+compromisso|com\s+muita\s+aplicação|com\s+muito\s+primor|com\s+muito\s+esmero|com\s+muita\s+minúcia|de\s+forma\s+caprichosa|de\s+forma\s+organizada|de\s+forma\s+pontual|de\s+forma\s+metódica|de\s+forma\s+rigorosa|de\s+forma\s+criteriosa|de\s+forma\s+cautelosa|de\s+forma\s+prudente|de\s+forma\s+sensata|de\s+forma\s+equilibrada|de\s+forma\s+ponderada|com\s+grande\s+capricho|com\s+grande\s+organização|com\s+grande\s+pontualidade|com\s+grande\s+método|com\s+grande\s+rigor|com\s+grande\s+critério|com\s+grande\s+cautela|com\s+grande\s+prudência|com\s+grande\s+sensatez|com\s+grande\s+equilíbrio|com\s+grande\s+ponderação|com\s+grande\s+tranquilidade|com\s+grande\s+responsabilidade|com\s+grande\s+compromisso|com\s+grande\s+aplicação|com\s+grande\s+primor|com\s+grande\s+esmero|com\s+grande\s+minúcia|com\s+bastante\s+capricho|com\s+bastante\s+organização|com\s+bastante\s+pontualidade|com\s+bastante\s+método|com\s+bastante\s+rigor|com\s+bastante\s+critério|com\s+bastante\s+cautela|com\s+bastante\s+prudência|com\s+bastante\s+sensatez|com\s+bastante\s+equilíbrio|com\s+bastante\s+ponderação|com\s+bastante\s+tranquilidade|com\s+bastante\s+responsabilidade|com\s+bastante\s+compromisso|com\s+bastante\s+aplicação|com\s+bastante\s+primor|com\s+bastante\s+esmero|com\s+bastante\s+minúcia|com\s+todo\s+o\s+capricho|com\s+toda\s+a\s+organização|com\s+toda\s+a\s+pontualidade|com\s+todo\s+o\s+método|com\s+todo\s+o\s+rigor|com\s+todo\s+o\s+critério|com\s+toda\s+a\s+cautela|com\s+toda\s+a\s+prudência|com\s+toda\s+a\s+sensatez|com\s+todo\s+o\s+equilíbrio|com\s+toda\s+a\s+ponderação|com\s+toda\s+a\s+tranquilidade|com\s+toda\s+a\s+responsabilidade|com\s+todo\s+o\s+compromisso|com\s+toda\s+a\s+aplicação|com\s+todo\s+o\s+primor|com\s+todo\s+o\s+esmero|com\s+toda\s+a\s+minúcia|de\s+maneira\s+detalhada|com\s+muito\s+detalhe|de\s+forma\s+detalhada|com\s+grande\s+detalhe|com\s+bastante\s+detalhe|com\s+todo\s+o\s+detalhe|de\s+maneira\s+serena|de\s+forma\s+leve|de\s+peito\s+tranquilo|com\s+a\s+alma\s+leve|de\s+coração\s+tranquilo|de\s+olhos\s+atentos|de\s+ouvidos\s+atentos|com\s+a\s+mente\s+serena|com\s+o\s+espírito\s+sereno|sem\s+qualquer\s+pressa|sem\s+qualquer\s+dúvida|com\s+toda\s+a\s+dedicação|com\s+muita\s+dedicação|com\s+bastante\s+zelo|com\s+grande\s+dedicação|de\s+forma\s+paciente|de\s+maneira\s+paciente|de\s+forma\s+atenta|de\s+peito\s+sereno|com\s+a\s+alma\s+tranquila|de\s+coração\s+sereno|de\s+sorriso\s+aberto|com\s+o\s+coração\s+leve|de\s+alma\s+tranquila|em\s+boa\s+hora|na\s+hora\s+exata|no\s+momento\s+exato|em\s+momento\s+oportuno|custe\s+o\s+que\s+custar|por\s+bem\s+ou\s+por\s+mal|de\s+uma\s+forma\s+ou\s+de\s+outra|querendo\s+ou\s+não|gostando\s+ou\s+não|de\s+bom\s+humor|de\s+mau\s+humor|em\s+alto\s+e\s+bom\s+som|a\s+plenos\s+pulmões|de\s+peito\s+aberto|de\s+coração\s+aberto|com\s+toda\s+a\s+calma|com\s+calma|com\s+paciência|com\s+cuidado|de\s+mãos\s+dadas|de\s+braços\s+abertos|de\s+cabeça\s+erguida|de\s+olhos\s+fechados|com\s+todo\s+o\s+respeito|com\s+toda\s+a\s+certeza|com\s+todo\s+o\s+carinho|com\s+todo\s+o\s+cuidado|a\s+passos\s+largos|em\s+ritmo\s+acelerado|sem\s+sombra\s+de\s+dúvida|sem\s+medo\s+de\s+errar|por\s+via\s+de\s+regra|em\s+linhas\s+gerais|de\s+um\s+modo\s+geral|a\s+bem\s+da\s+verdade|em\s+última\s+análise|ao\s+pé\s+da\s+letra|com\s+os\s+pés\s+no\s+chão|de\s+vez\s+em\s+quando|daqui\s+a\s+pouco|o\s+quanto\s+antes|de\s+novo|em\s+breve|sem\s+dúvida|com\s+certeza|mais\s+tarde|de\s+imediato|por\s+enquanto|às\s+vezes|em\s+seguida|de\s+repente|por\s+acaso|sem\s+falta|com\s+urgência|de\s+pressa|pela\s+manhã|pela\s+tarde|à\s+noite|logo\s+mais|a\s+qualquer\s+momento|a\s+todo\s+momento|a\s+qualquer\s+hora|em\s+algum\s+momento|em\s+outro\s+momento|em\s+pouco\s+tempo|dentro\s+em\s+pouco|em\s+instantes|por\s+ora|por\s+agora|neste\s+momento|nesse\s+momento|ao\s+mesmo\s+tempo|de\s+tempos\s+em\s+tempos|de\s+quando\s+em\s+quando|de\s+hora\s+em\s+hora|a\s+qualquer\s+instante|de\s+qualquer\s+forma|de\s+qualquer\s+jeito|por\s+via\s+das\s+dúvidas|antes\s+de\s+mais\s+nada|de\s+uma\s+vez|desde\s+já|a\s+partir\s+de\s+agora|daqui\s+em\s+diante|de\s+agora\s+em\s+diante|de\s+hoje\s+em\s+diante|em\s+primeiro\s+lugar|em\s+segundo\s+lugar|por\s+fim|ao\s+final|no\s+final|a\s+seguir|de\s+propósito|sem\s+querer|por\s+engano|em\s+silêncio|em\s+voz\s+alta|em\s+voz\s+baixa|de\s+bom\s+grado|a\s+contragosto|em\s+geral|em\s+particular|em\s+especial|de\s+qualquer\s+maneira|de\s+qualquer\s+modo|em\s+todo\s+caso|de\s+todo\s+modo|de\s+antemão|com\s+antecedência|em\s+cima\s+da\s+hora|de\s+última\s+hora|sem\s+demora|de\s+pronto|a\s+tempo|de\s+manhã|de\s+tarde|de\s+noite|de\s+madrugada|ao\s+amanhecer|ao\s+entardecer|ao\s+anoitecer|aos\s+poucos|pouco\s+a\s+pouco|passo\s+a\s+passo|mais\s+uma\s+vez|outra\s+vez|de\s+uma\s+só\s+vez|de\s+vez|a\s+sério|de\s+verdade|para\s+valer|por\s+descuido|por\s+distração|a\s+todo\s+custo|por\s+completo|por\s+inteiro|em\s+definitivo|a\s+longo\s+prazo|a\s+curto\s+prazo|a\s+médio\s+prazo|em\s+contrapartida|em\s+compensação|ao\s+contrário|a\s+princípio|em\s+princípio|a\s+rigor|em\s+tese|na\s+prática|no\s+fundo|por\s+sorte|por\s+azar|por\s+pouco|em\s+excesso|em\s+demasia|à\s+vontade|a\s+pedido|no\s+dia\s+seguinte|ao\s+cair\s+da\s+noite|de\s+toda\s+sorte|a\s+toda\s+hora|a\s+todo\s+instante|a\s+qualquer\s+custo|a\s+qualquer\s+preço|a\s+qualquer\s+tempo|em\s+qualquer\s+caso|em\s+hipótese\s+alguma|de\s+forma\s+alguma|de\s+jeito\s+nenhum|na\s+hora\s+certa|no\s+momento\s+certo|em\s+tempo\s+hábil|a\s+todo\s+vapor|a\s+toda\s+velocidade|fora\s+de\s+hora|a\s+seu\s+tempo|no\s+devido\s+tempo|ao\s+longo\s+do\s+tempo|dia\s+após\s+dia|dia\s+a\s+dia|hora\s+após\s+hora|de\s+dia\s+em\s+dia|de\s+mês\s+em\s+mês|vez\s+por\s+outra|uma\s+vez\s+ou\s+outra|muitas\s+vezes|em\s+tempo\s+real|a\s+qualquer\s+minuto|de\s+hora\s+marcada|em\s+cima\s+do\s+lance|de\s+última\s+hora|a\s+todo\s+tempo|o\s+tempo\s+todo|em\s+qualquer\s+momento|de\s+instante\s+em\s+instante|de\s+minuto\s+em\s+minuto|de\s+segundo\s+em\s+segundo|em\s+questão\s+de\s+minutos|em\s+questão\s+de\s+segundos|num\s+piscar\s+de\s+olhos|de\s+súbito|de\s+chofre|de\s+improviso|de\s+surpresa|sem\s+aviso|de\s+caso\s+pensado|lado\s+a\s+lado|cara\s+a\s+cara|frente\s+a\s+frente|em\s+conjunto|em\s+parceria|de\s+perto|[a-zà-öø-ÿ]+mente)\s+){0,2}(?:escrever|mandar|enviar|responder|retornar|digitar|teclar|postar|publicar|encaminhar|divulgar|repassar|anunciar|transmitir|comunicar|notificar|avisar|alertar|sinalizar|informar|relatar|participar|descrever|narrar|explicar|contar|demonstrar|apresentar|mostrar|exibir|entregar))((?:\s+(?:mensagem|e-mail|email|whatsapp|zap|texto|recado))?(?:\s+(?:no|pelo|via)\s+(?:whatsapp|zap))?\s+(?:para|pra|ao|à|a)\s+(?:a\s+|o\s+)?)(clara|rosa|vitória|vitoria|esperança|esperanca|marco)(?=\s+(?:(?:ontem|hoje|agora|cedo|depois|sobre|com|e|que|para|pra|por|no|na|durante)\b|amanhã(?![a-zà-öø-ÿ]))|[,.;!?]|\s*$)/gi,
    (_trecho, verbo: string, meio: string) => `${verbo}${meio}[nome removido]`,
  );
  out = out.replace(
    /\b(compartilhei|compartilhou|compartilharam|compartilharei|compartilhará|compartilharão|compartilhando|compartilhamos|compartilharia|compartilharíamos|compartilhariam|(?:vou|vai|vamos|vão|irei|irá|iremos|irão|iria|iríamos|iriam)\s+(?:(?:já|logo|ainda|também|só|apenas|agora|hoje|amanhã|depois|cedo|sempre|nunca|talvez|mesmo|sim|antes|ontem|anteontem|tarde|aqui|ali|lá|aí|cá|perto|longe|dentro|fora|adiante|atrás|assim|então|enfim|bem|muito|pouco|bastante|demais|quase|somente|inclusive|sobretudo|depressa|devagar|direto|quiçá|porventura|jamais|acaso|tampouco|sequer|aliás|ademais|outrossim|afinal|outrora|melhor|mais|menos|mal|pior|tanto|quanto|tão|quão|oxalá|todavia|contudo|entretanto|porém|portanto|pois|mormente|acolá|além|aquém|acima|abaixo|diante|defronte|detrás|algures|alhures|nenhures|deveras|assaz|mui|sobremaneira|sobremodo|debalde|decerto|não|nem|muitíssimo|pouquíssimo|cedíssimo|tardíssimo|destarte|dessarte|antanho|agorinha|cedinho|devagarinho|rapidinho|pertinho|rapidíssimo|pertíssimo|longíssimo|junto|online|breve|súbito|embora|afora|rápido|manso|quieto|sozinho|presencial|remoto|virtual|digital|híbrido|síncrono|assíncrono|lento|calmo|tranquilo|atento|discreto|sereno|alegre|focado|concentrado|motivado|animado|confiante|seguro|firme|gentil|cordial|disposto|decidido|empenhado|dedicado|comprometido|entusiasmado|preparado|interessado|empolgado|orgulhoso|agradecido|pontual|assíduo|aplicado|esforçado|caprichoso|zeloso|cuidadoso|atencioso|prestativo|solícito|diligente|metódico|organizado|proativo|colaborativo|participativo|receptivo|acolhedor|respeitoso|educado|prestável|comunicativo|tolerante|flexível|adaptável|resiliente|perseverante|determinado|corajoso|otimista|esperançoso|generoso|solidário|leal|fiel|honesto|íntegro|sincero|transparente|empático|compreensivo|diplomático|equilibrado|sensato|contagiante|inspirador|motivador|encorajador|incentivador|estimulante|revigorante|edificante|cativante|envolvente|fascinante|de\s+olhos\s+firmes|de\s+ouvidos\s+abertos|com\s+a\s+mente\s+leve|com\s+o\s+espírito\s+leve|sem\s+receio\s+nenhum|sem\s+temor\s+nenhum|com\s+toda\s+a\s+energia|com\s+muita\s+energia|com\s+bastante\s+energia|com\s+grande\s+energia|de\s+forma\s+enérgica|de\s+maneira\s+enérgica|de\s+forma\s+firme|de\s+forma\s+constante|de\s+forma\s+perseverante|de\s+forma\s+tenaz|de\s+forma\s+resoluta|de\s+maneira\s+determinada|com\s+muita\s+determinação|de\s+forma\s+determinada|com\s+grande\s+determinação|com\s+bastante\s+determinação|com\s+toda\s+a\s+determinação|de\s+maneira\s+empenhada|com\s+muito\s+empenho|de\s+forma\s+empenhada|com\s+bastante\s+empenho|de\s+maneira\s+esforçada|com\s+muito\s+esforço|de\s+forma\s+esforçada|com\s+grande\s+esforço|com\s+bastante\s+esforço|com\s+todo\s+o\s+esforço|de\s+maneira\s+apurada|com\s+muito\s+apuro|de\s+forma\s+apurada|com\s+grande\s+apuro|com\s+bastante\s+apuro|com\s+todo\s+o\s+apuro|de\s+maneira\s+requintada|com\s+muito\s+requinte|de\s+forma\s+requintada|com\s+grande\s+requinte|com\s+bastante\s+requinte|com\s+todo\s+o\s+requinte|de\s+maneira\s+fina|com\s+muita\s+fineza|de\s+forma\s+fina|com\s+grande\s+fineza|com\s+bastante\s+fineza|com\s+toda\s+a\s+fineza|de\s+maneira\s+sutil|de\s+maneira\s+elegante|de\s+maneira\s+distinta|de\s+maneira\s+sofisticada|de\s+maneira\s+refinada|de\s+maneira\s+polida|de\s+maneira\s+urbana|de\s+maneira\s+civilizada|de\s+maneira\s+graciosa|de\s+maneira\s+encantadora|de\s+maneira\s+carismática|de\s+maneira\s+magnética|de\s+maneira\s+fascinante|de\s+maneira\s+admirável|de\s+maneira\s+reverente|de\s+maneira\s+venerável|de\s+maneira\s+estimável|de\s+maneira\s+considerada|de\s+maneira\s+deferente|de\s+maneira\s+honrosa|com\s+muita\s+sutileza|com\s+muita\s+elegância|com\s+muita\s+distinção|com\s+muita\s+sofisticação|com\s+muito\s+refinamento|com\s+muita\s+polidez|com\s+muita\s+urbanidade|com\s+muita\s+civilidade|com\s+muita\s+graciosidade|com\s+muito\s+encantamento|com\s+muito\s+carisma|com\s+muito\s+magnetismo|com\s+muito\s+fascínio|com\s+muita\s+admiração|com\s+muita\s+reverência|com\s+muita\s+veneração|com\s+muita\s+estima|com\s+muita\s+consideração|com\s+muita\s+deferência|com\s+muita\s+honra|de\s+forma\s+sutil|de\s+forma\s+elegante|de\s+forma\s+distinta|de\s+forma\s+sofisticada|de\s+forma\s+refinada|de\s+forma\s+polida|de\s+forma\s+urbana|de\s+forma\s+civilizada|de\s+forma\s+graciosa|de\s+forma\s+encantadora|de\s+forma\s+carismática|de\s+forma\s+magnética|de\s+forma\s+fascinante|de\s+forma\s+admirável|de\s+forma\s+reverente|de\s+forma\s+venerável|de\s+forma\s+estimável|de\s+forma\s+considerada|de\s+forma\s+deferente|de\s+forma\s+honrosa|com\s+grande\s+sutileza|com\s+grande\s+elegância|com\s+grande\s+distinção|com\s+grande\s+sofisticação|com\s+grande\s+refinamento|com\s+grande\s+polidez|com\s+grande\s+urbanidade|com\s+grande\s+civilidade|com\s+grande\s+graciosidade|com\s+grande\s+encantamento|com\s+grande\s+carisma|com\s+grande\s+magnetismo|com\s+grande\s+fascínio|com\s+grande\s+admiração|com\s+grande\s+reverência|com\s+grande\s+veneração|com\s+grande\s+estima|com\s+grande\s+consideração|com\s+grande\s+deferência|com\s+grande\s+honra|com\s+bastante\s+sutileza|com\s+bastante\s+elegância|com\s+bastante\s+distinção|com\s+bastante\s+sofisticação|com\s+bastante\s+refinamento|com\s+bastante\s+polidez|com\s+bastante\s+urbanidade|com\s+bastante\s+civilidade|com\s+bastante\s+graciosidade|com\s+bastante\s+encantamento|com\s+bastante\s+carisma|com\s+bastante\s+magnetismo|com\s+bastante\s+fascínio|com\s+bastante\s+admiração|com\s+bastante\s+reverência|com\s+bastante\s+veneração|com\s+bastante\s+estima|com\s+bastante\s+consideração|com\s+bastante\s+deferência|com\s+bastante\s+honra|com\s+toda\s+a\s+sutileza|com\s+toda\s+a\s+elegância|com\s+toda\s+a\s+distinção|com\s+toda\s+a\s+sofisticação|com\s+todo\s+o\s+refinamento|com\s+toda\s+a\s+polidez|com\s+toda\s+a\s+urbanidade|com\s+toda\s+a\s+civilidade|com\s+toda\s+a\s+graciosidade|com\s+todo\s+o\s+encantamento|com\s+todo\s+o\s+carisma|com\s+todo\s+o\s+magnetismo|com\s+todo\s+o\s+fascínio|com\s+toda\s+a\s+admiração|com\s+toda\s+a\s+reverência|com\s+toda\s+a\s+veneração|com\s+toda\s+a\s+estima|com\s+toda\s+a\s+consideração|com\s+toda\s+a\s+deferência|com\s+toda\s+a\s+honra|de\s+coração\s+firme|de\s+sorriso\s+sereno|com\s+o\s+coração\s+firme|de\s+alma\s+firme|de\s+olhos\s+tranquilos|de\s+ouvidos\s+firmes|de\s+olhos\s+vivos|de\s+ouvidos\s+ligados|com\s+a\s+mente\s+focada|com\s+o\s+espírito\s+aberto|sem\s+receio\s+algum|sem\s+temor\s+algum|com\s+toda\s+a\s+disposição|com\s+muita\s+disposição|com\s+bastante\s+dedicação|com\s+grande\s+cuidado|de\s+forma\s+dedicada|de\s+maneira\s+dedicada|de\s+forma\s+cuidadosa|com\s+a\s+alma\s+serena|de\s+coração\s+disposto|de\s+sorriso\s+leve|com\s+o\s+coração\s+sereno|de\s+alma\s+serena|de\s+olhos\s+serenos|de\s+portas\s+abertas|de\s+coração\s+leve|de\s+alma\s+leve|com\s+a\s+cabeça\s+fria|com\s+o\s+coração\s+tranquilo|sem\s+pressa\s+nenhuma|sem\s+nenhuma\s+pressa|sob\s+hipótese\s+alguma|de\s+maneira\s+alguma|com\s+toda\s+a\s+atenção|com\s+muita\s+atenção|com\s+bastante\s+cuidado|com\s+todo\s+o\s+empenho|com\s+grande\s+empenho|de\s+forma\s+tranquila|de\s+forma\s+responsável|de\s+forma\s+comprometida|de\s+forma\s+aplicada|de\s+forma\s+primorosa|de\s+forma\s+esmerada|de\s+forma\s+minuciosa|de\s+maneira\s+tranquila|de\s+maneira\s+responsável|de\s+maneira\s+comprometida|de\s+maneira\s+aplicada|de\s+maneira\s+primorosa|de\s+maneira\s+esmerada|de\s+maneira\s+minuciosa|de\s+forma\s+calma|com\s+espírito\s+leve|de\s+peito\s+leve|de\s+braços\s+cruzados|de\s+olhos\s+bem\s+abertos|de\s+ouvidos\s+bem\s+abertos|com\s+a\s+mente\s+aberta|com\s+a\s+mente\s+tranquila|com\s+o\s+espírito\s+tranquilo|sem\s+pressa\s+alguma|sem\s+nenhuma\s+dúvida|com\s+toda\s+a\s+paciência|com\s+muita\s+paciência|com\s+bastante\s+atenção|com\s+todo\s+o\s+zelo|de\s+maneira\s+zelosa|com\s+muito\s+zelo|de\s+forma\s+zelosa|de\s+maneira\s+afincada|de\s+maneira\s+devotada|de\s+maneira\s+fervorosa|de\s+maneira\s+entusiasmada|de\s+maneira\s+animada|de\s+maneira\s+vigorosa|de\s+maneira\s+aguerrida|de\s+maneira\s+brava|de\s+maneira\s+corajosa|de\s+maneira\s+ousada|de\s+maneira\s+audaciosa|de\s+maneira\s+intrépida|de\s+maneira\s+destemida|de\s+maneira\s+firme|de\s+maneira\s+constante|de\s+maneira\s+perseverante|de\s+maneira\s+tenaz|de\s+maneira\s+resoluta|com\s+muito\s+afinco|com\s+muita\s+devoção|com\s+muito\s+fervor|com\s+muito\s+entusiasmo|com\s+muito\s+ânimo|com\s+muito\s+vigor|com\s+muita\s+garra|com\s+muita\s+bravura|com\s+muita\s+coragem|com\s+muita\s+ousadia|com\s+muita\s+audácia|com\s+muita\s+intrepidez|com\s+muito\s+destemor|com\s+muita\s+firmeza|com\s+muita\s+constância|com\s+muita\s+perseverança|com\s+muita\s+tenacidade|com\s+muita\s+resolução|de\s+forma\s+afincada|de\s+forma\s+devotada|de\s+forma\s+fervorosa|de\s+forma\s+entusiasmada|de\s+forma\s+animada|de\s+forma\s+vigorosa|de\s+forma\s+aguerrida|de\s+forma\s+brava|de\s+forma\s+corajosa|de\s+forma\s+ousada|de\s+forma\s+audaciosa|de\s+forma\s+intrépida|de\s+forma\s+destemida|com\s+grande\s+afinco|com\s+grande\s+devoção|com\s+grande\s+fervor|com\s+grande\s+entusiasmo|com\s+grande\s+ânimo|com\s+grande\s+vigor|com\s+grande\s+garra|com\s+grande\s+bravura|com\s+grande\s+coragem|com\s+grande\s+ousadia|com\s+grande\s+audácia|com\s+grande\s+intrepidez|com\s+grande\s+destemor|com\s+grande\s+firmeza|com\s+grande\s+constância|com\s+grande\s+perseverança|com\s+grande\s+tenacidade|com\s+grande\s+resolução|com\s+bastante\s+afinco|com\s+bastante\s+devoção|com\s+bastante\s+fervor|com\s+bastante\s+entusiasmo|com\s+bastante\s+ânimo|com\s+bastante\s+vigor|com\s+bastante\s+garra|com\s+bastante\s+bravura|com\s+bastante\s+coragem|com\s+bastante\s+ousadia|com\s+bastante\s+audácia|com\s+bastante\s+intrepidez|com\s+bastante\s+destemor|com\s+bastante\s+firmeza|com\s+bastante\s+constância|com\s+bastante\s+perseverança|com\s+bastante\s+tenacidade|com\s+bastante\s+resolução|com\s+todo\s+o\s+afinco|com\s+toda\s+a\s+devoção|com\s+todo\s+o\s+fervor|com\s+todo\s+o\s+entusiasmo|com\s+todo\s+o\s+ânimo|com\s+todo\s+o\s+vigor|com\s+toda\s+a\s+garra|com\s+toda\s+a\s+bravura|com\s+toda\s+a\s+coragem|com\s+toda\s+a\s+ousadia|com\s+toda\s+a\s+audácia|com\s+toda\s+a\s+intrepidez|com\s+todo\s+o\s+destemor|com\s+toda\s+a\s+firmeza|com\s+toda\s+a\s+constância|com\s+toda\s+a\s+perseverança|com\s+toda\s+a\s+tenacidade|com\s+toda\s+a\s+resolução|com\s+grande\s+zelo|de\s+forma\s+serena|com\s+o\s+coração\s+aberto|com\s+os\s+braços\s+abertos|com\s+muita\s+calma|com\s+bastante\s+calma|de\s+espírito\s+leve|sem\s+medo\s+nenhum|com\s+toda\s+a\s+confiança|com\s+muita\s+confiança|de\s+forma\s+confiante|com\s+toda\s+a\s+serenidade|de\s+boa\s+vontade|sem\s+medo\s+algum|com\s+muita\s+serenidade|de\s+maneira\s+leve|com\s+boa\s+vontade|com\s+muito\s+carinho|de\s+forma\s+carinhosa|com\s+toda\s+a\s+gentileza|de\s+forma\s+gentil|com\s+muita\s+gentileza|de\s+maneira\s+gentil|com\s+bastante\s+serenidade|com\s+bastante\s+carinho|de\s+maneira\s+carinhosa|com\s+muita\s+leveza|com\s+bastante\s+gentileza|com\s+muita\s+delicadeza|de\s+maneira\s+delicada|com\s+bastante\s+leveza|com\s+muita\s+ternura|de\s+maneira\s+terna|com\s+bastante\s+delicadeza|de\s+forma\s+delicada|com\s+bastante\s+ternura|de\s+forma\s+terna|com\s+muita\s+doçura|de\s+maneira\s+doce|com\s+bastante\s+doçura|de\s+forma\s+doce|com\s+muito\s+afeto|de\s+maneira\s+afetuosa|com\s+bastante\s+afeto|de\s+forma\s+afetuosa|com\s+todo\s+o\s+afeto|com\s+toda\s+a\s+doçura|com\s+grande\s+afeto|de\s+forma\s+afetiva|de\s+maneira\s+afetiva|com\s+grande\s+doçura|com\s+toda\s+a\s+ternura|com\s+grande\s+ternura|de\s+maneira\s+amorosa|com\s+muito\s+amor|de\s+forma\s+amorosa|com\s+grande\s+carinho|com\s+todo\s+o\s+amor|com\s+bastante\s+amor|com\s+grande\s+amor|com\s+toda\s+a\s+afeição|com\s+grande\s+afeição|com\s+muito\s+apreço|com\s+grande\s+apreço|de\s+maneira\s+calorosa|com\s+bastante\s+afeição|com\s+todo\s+o\s+apreço|com\s+bastante\s+apreço|de\s+forma\s+calorosa|de\s+maneira\s+acolhedora|com\s+muito\s+acolhimento|de\s+forma\s+acolhedora|com\s+grande\s+acolhimento|com\s+bastante\s+acolhimento|com\s+todo\s+o\s+acolhimento|de\s+maneira\s+receptiva|com\s+muita\s+receptividade|de\s+forma\s+receptiva|com\s+grande\s+receptividade|com\s+bastante\s+receptividade|com\s+toda\s+a\s+receptividade|de\s+maneira\s+hospitaleira|com\s+muita\s+hospitalidade|de\s+forma\s+hospitaleira|com\s+grande\s+hospitalidade|com\s+bastante\s+hospitalidade|com\s+toda\s+a\s+hospitalidade|de\s+maneira\s+cordial|com\s+muita\s+cordialidade|de\s+forma\s+cordial|com\s+grande\s+cordialidade|com\s+bastante\s+cordialidade|com\s+toda\s+a\s+cordialidade|de\s+maneira\s+amável|com\s+muita\s+amabilidade|de\s+forma\s+amável|com\s+grande\s+amabilidade|com\s+bastante\s+amabilidade|com\s+toda\s+a\s+amabilidade|de\s+maneira\s+simpática|de\s+maneira\s+afável|de\s+maneira\s+amigável|de\s+maneira\s+cortês|de\s+maneira\s+educada|de\s+maneira\s+generosa|de\s+maneira\s+bondosa|de\s+maneira\s+benevolente|de\s+maneira\s+altruísta|de\s+maneira\s+solidária|com\s+muita\s+simpatia|com\s+muita\s+afabilidade|com\s+muita\s+amigabilidade|com\s+muita\s+cortesia|com\s+muita\s+educação|com\s+muita\s+generosidade|com\s+muita\s+bondade|com\s+muita\s+benevolência|com\s+muito\s+altruísmo|com\s+muita\s+solidariedade|de\s+forma\s+simpática|de\s+forma\s+afável|de\s+forma\s+amigável|de\s+forma\s+cortês|de\s+forma\s+educada|de\s+forma\s+generosa|de\s+forma\s+bondosa|de\s+forma\s+benevolente|de\s+forma\s+altruísta|de\s+forma\s+solidária|com\s+grande\s+simpatia|com\s+grande\s+afabilidade|com\s+grande\s+amigabilidade|com\s+grande\s+cortesia|com\s+grande\s+educação|com\s+grande\s+generosidade|com\s+grande\s+bondade|com\s+grande\s+benevolência|com\s+grande\s+altruísmo|com\s+grande\s+solidariedade|com\s+bastante\s+simpatia|com\s+bastante\s+afabilidade|com\s+bastante\s+amigabilidade|com\s+bastante\s+cortesia|com\s+bastante\s+educação|com\s+bastante\s+generosidade|com\s+bastante\s+bondade|com\s+bastante\s+benevolência|com\s+bastante\s+altruísmo|com\s+bastante\s+solidariedade|com\s+toda\s+a\s+simpatia|com\s+toda\s+a\s+afabilidade|com\s+toda\s+a\s+amigabilidade|com\s+toda\s+a\s+cortesia|com\s+toda\s+a\s+educação|com\s+toda\s+a\s+generosidade|com\s+toda\s+a\s+bondade|com\s+toda\s+a\s+benevolência|com\s+todo\s+o\s+altruísmo|com\s+toda\s+a\s+solidariedade|de\s+maneira\s+prestativa|de\s+maneira\s+solícita|com\s+muita\s+prestatividade|com\s+muita\s+solicitude|de\s+forma\s+prestativa|de\s+forma\s+solícita|com\s+grande\s+prestatividade|com\s+grande\s+solicitude|com\s+bastante\s+prestatividade|com\s+bastante\s+solicitude|com\s+toda\s+a\s+prestatividade|com\s+toda\s+a\s+solicitude|de\s+maneira\s+diligente|com\s+muita\s+diligência|de\s+forma\s+diligente|com\s+grande\s+diligência|com\s+bastante\s+diligência|com\s+toda\s+a\s+diligência|de\s+maneira\s+caprichosa|de\s+maneira\s+organizada|de\s+maneira\s+pontual|de\s+maneira\s+metódica|de\s+maneira\s+rigorosa|de\s+maneira\s+criteriosa|de\s+maneira\s+cautelosa|de\s+maneira\s+prudente|de\s+maneira\s+sensata|de\s+maneira\s+equilibrada|de\s+maneira\s+ponderada|com\s+muito\s+capricho|com\s+muita\s+organização|com\s+muita\s+pontualidade|com\s+muito\s+método|com\s+muito\s+rigor|com\s+muito\s+critério|com\s+muita\s+cautela|com\s+muita\s+prudência|com\s+muita\s+sensatez|com\s+muito\s+equilíbrio|com\s+muita\s+ponderação|com\s+muita\s+tranquilidade|com\s+muita\s+responsabilidade|com\s+muito\s+compromisso|com\s+muita\s+aplicação|com\s+muito\s+primor|com\s+muito\s+esmero|com\s+muita\s+minúcia|de\s+forma\s+caprichosa|de\s+forma\s+organizada|de\s+forma\s+pontual|de\s+forma\s+metódica|de\s+forma\s+rigorosa|de\s+forma\s+criteriosa|de\s+forma\s+cautelosa|de\s+forma\s+prudente|de\s+forma\s+sensata|de\s+forma\s+equilibrada|de\s+forma\s+ponderada|com\s+grande\s+capricho|com\s+grande\s+organização|com\s+grande\s+pontualidade|com\s+grande\s+método|com\s+grande\s+rigor|com\s+grande\s+critério|com\s+grande\s+cautela|com\s+grande\s+prudência|com\s+grande\s+sensatez|com\s+grande\s+equilíbrio|com\s+grande\s+ponderação|com\s+grande\s+tranquilidade|com\s+grande\s+responsabilidade|com\s+grande\s+compromisso|com\s+grande\s+aplicação|com\s+grande\s+primor|com\s+grande\s+esmero|com\s+grande\s+minúcia|com\s+bastante\s+capricho|com\s+bastante\s+organização|com\s+bastante\s+pontualidade|com\s+bastante\s+método|com\s+bastante\s+rigor|com\s+bastante\s+critério|com\s+bastante\s+cautela|com\s+bastante\s+prudência|com\s+bastante\s+sensatez|com\s+bastante\s+equilíbrio|com\s+bastante\s+ponderação|com\s+bastante\s+tranquilidade|com\s+bastante\s+responsabilidade|com\s+bastante\s+compromisso|com\s+bastante\s+aplicação|com\s+bastante\s+primor|com\s+bastante\s+esmero|com\s+bastante\s+minúcia|com\s+todo\s+o\s+capricho|com\s+toda\s+a\s+organização|com\s+toda\s+a\s+pontualidade|com\s+todo\s+o\s+método|com\s+todo\s+o\s+rigor|com\s+todo\s+o\s+critério|com\s+toda\s+a\s+cautela|com\s+toda\s+a\s+prudência|com\s+toda\s+a\s+sensatez|com\s+todo\s+o\s+equilíbrio|com\s+toda\s+a\s+ponderação|com\s+toda\s+a\s+tranquilidade|com\s+toda\s+a\s+responsabilidade|com\s+todo\s+o\s+compromisso|com\s+toda\s+a\s+aplicação|com\s+todo\s+o\s+primor|com\s+todo\s+o\s+esmero|com\s+toda\s+a\s+minúcia|de\s+maneira\s+detalhada|com\s+muito\s+detalhe|de\s+forma\s+detalhada|com\s+grande\s+detalhe|com\s+bastante\s+detalhe|com\s+todo\s+o\s+detalhe|de\s+maneira\s+serena|de\s+forma\s+leve|de\s+peito\s+tranquilo|com\s+a\s+alma\s+leve|de\s+coração\s+tranquilo|de\s+olhos\s+atentos|de\s+ouvidos\s+atentos|com\s+a\s+mente\s+serena|com\s+o\s+espírito\s+sereno|sem\s+qualquer\s+pressa|sem\s+qualquer\s+dúvida|com\s+toda\s+a\s+dedicação|com\s+muita\s+dedicação|com\s+bastante\s+zelo|com\s+grande\s+dedicação|de\s+forma\s+paciente|de\s+maneira\s+paciente|de\s+forma\s+atenta|de\s+peito\s+sereno|com\s+a\s+alma\s+tranquila|de\s+coração\s+sereno|de\s+sorriso\s+aberto|com\s+o\s+coração\s+leve|de\s+alma\s+tranquila|em\s+boa\s+hora|na\s+hora\s+exata|no\s+momento\s+exato|em\s+momento\s+oportuno|custe\s+o\s+que\s+custar|por\s+bem\s+ou\s+por\s+mal|de\s+uma\s+forma\s+ou\s+de\s+outra|querendo\s+ou\s+não|gostando\s+ou\s+não|de\s+bom\s+humor|de\s+mau\s+humor|em\s+alto\s+e\s+bom\s+som|a\s+plenos\s+pulmões|de\s+peito\s+aberto|de\s+coração\s+aberto|com\s+toda\s+a\s+calma|com\s+calma|com\s+paciência|com\s+cuidado|de\s+mãos\s+dadas|de\s+braços\s+abertos|de\s+cabeça\s+erguida|de\s+olhos\s+fechados|com\s+todo\s+o\s+respeito|com\s+toda\s+a\s+certeza|com\s+todo\s+o\s+carinho|com\s+todo\s+o\s+cuidado|a\s+passos\s+largos|em\s+ritmo\s+acelerado|sem\s+sombra\s+de\s+dúvida|sem\s+medo\s+de\s+errar|por\s+via\s+de\s+regra|em\s+linhas\s+gerais|de\s+um\s+modo\s+geral|a\s+bem\s+da\s+verdade|em\s+última\s+análise|ao\s+pé\s+da\s+letra|com\s+os\s+pés\s+no\s+chão|de\s+vez\s+em\s+quando|daqui\s+a\s+pouco|o\s+quanto\s+antes|de\s+novo|em\s+breve|sem\s+dúvida|com\s+certeza|mais\s+tarde|de\s+imediato|por\s+enquanto|às\s+vezes|em\s+seguida|de\s+repente|por\s+acaso|sem\s+falta|com\s+urgência|de\s+pressa|pela\s+manhã|pela\s+tarde|à\s+noite|logo\s+mais|a\s+qualquer\s+momento|a\s+todo\s+momento|a\s+qualquer\s+hora|em\s+algum\s+momento|em\s+outro\s+momento|em\s+pouco\s+tempo|dentro\s+em\s+pouco|em\s+instantes|por\s+ora|por\s+agora|neste\s+momento|nesse\s+momento|ao\s+mesmo\s+tempo|de\s+tempos\s+em\s+tempos|de\s+quando\s+em\s+quando|de\s+hora\s+em\s+hora|a\s+qualquer\s+instante|de\s+qualquer\s+forma|de\s+qualquer\s+jeito|por\s+via\s+das\s+dúvidas|antes\s+de\s+mais\s+nada|de\s+uma\s+vez|desde\s+já|a\s+partir\s+de\s+agora|daqui\s+em\s+diante|de\s+agora\s+em\s+diante|de\s+hoje\s+em\s+diante|em\s+primeiro\s+lugar|em\s+segundo\s+lugar|por\s+fim|ao\s+final|no\s+final|a\s+seguir|de\s+propósito|sem\s+querer|por\s+engano|em\s+silêncio|em\s+voz\s+alta|em\s+voz\s+baixa|de\s+bom\s+grado|a\s+contragosto|em\s+geral|em\s+particular|em\s+especial|de\s+qualquer\s+maneira|de\s+qualquer\s+modo|em\s+todo\s+caso|de\s+todo\s+modo|de\s+antemão|com\s+antecedência|em\s+cima\s+da\s+hora|de\s+última\s+hora|sem\s+demora|de\s+pronto|a\s+tempo|de\s+manhã|de\s+tarde|de\s+noite|de\s+madrugada|ao\s+amanhecer|ao\s+entardecer|ao\s+anoitecer|aos\s+poucos|pouco\s+a\s+pouco|passo\s+a\s+passo|mais\s+uma\s+vez|outra\s+vez|de\s+uma\s+só\s+vez|de\s+vez|a\s+sério|de\s+verdade|para\s+valer|por\s+descuido|por\s+distração|a\s+todo\s+custo|por\s+completo|por\s+inteiro|em\s+definitivo|a\s+longo\s+prazo|a\s+curto\s+prazo|a\s+médio\s+prazo|em\s+contrapartida|em\s+compensação|ao\s+contrário|a\s+princípio|em\s+princípio|a\s+rigor|em\s+tese|na\s+prática|no\s+fundo|por\s+sorte|por\s+azar|por\s+pouco|em\s+excesso|em\s+demasia|à\s+vontade|a\s+pedido|no\s+dia\s+seguinte|ao\s+cair\s+da\s+noite|de\s+toda\s+sorte|a\s+toda\s+hora|a\s+todo\s+instante|a\s+qualquer\s+custo|a\s+qualquer\s+preço|a\s+qualquer\s+tempo|em\s+qualquer\s+caso|em\s+hipótese\s+alguma|de\s+forma\s+alguma|de\s+jeito\s+nenhum|na\s+hora\s+certa|no\s+momento\s+certo|em\s+tempo\s+hábil|a\s+todo\s+vapor|a\s+toda\s+velocidade|fora\s+de\s+hora|a\s+seu\s+tempo|no\s+devido\s+tempo|ao\s+longo\s+do\s+tempo|dia\s+após\s+dia|dia\s+a\s+dia|hora\s+após\s+hora|de\s+dia\s+em\s+dia|de\s+mês\s+em\s+mês|vez\s+por\s+outra|uma\s+vez\s+ou\s+outra|muitas\s+vezes|em\s+tempo\s+real|a\s+qualquer\s+minuto|de\s+hora\s+marcada|em\s+cima\s+do\s+lance|de\s+última\s+hora|a\s+todo\s+tempo|o\s+tempo\s+todo|em\s+qualquer\s+momento|de\s+instante\s+em\s+instante|de\s+minuto\s+em\s+minuto|de\s+segundo\s+em\s+segundo|em\s+questão\s+de\s+minutos|em\s+questão\s+de\s+segundos|num\s+piscar\s+de\s+olhos|de\s+súbito|de\s+chofre|de\s+improviso|de\s+surpresa|sem\s+aviso|de\s+caso\s+pensado|lado\s+a\s+lado|cara\s+a\s+cara|frente\s+a\s+frente|em\s+conjunto|em\s+parceria|de\s+perto|[a-zà-öø-ÿ]+mente)\s+){0,2}(?:compartilhar))((?:\s+(?:mensagem|e-mail|email|whatsapp|zap|texto|recado))?(?:\s+(?:no|pelo|via)\s+(?:whatsapp|zap))?\s+com\s+(?:a\s+|o\s+)?)(clara|rosa|vitória|vitoria|esperança|esperanca|marco)(?=\s+(?:(?:ontem|hoje|agora|cedo|depois|sobre|com|e|que|para|pra|por|no|na|durante)\b|amanhã(?![a-zà-öø-ÿ]))|[,.;!?]|\s*$)/gi,
    (_trecho, verbo: string, meio: string) => `${verbo}${meio}[nome removido]`,
  );
  out = out.replace(
    /\b(chamei|chamou|chamarei|chamará|chamarão|chamando|chamaram|digitei|digitou|digitaram|digitarei|digitará|digitarão|digitando|teclei|teclou|teclaram|teclarei|teclará|teclarão|teclando|chamamos|digitamos|teclamos|chamaria|chamaríamos|chamariam|digitaria|digitaríamos|digitariam|teclaria|teclaríamos|teclariam|(?:vou|vai|vamos|vão|irei|irá|iremos|irão|iria|iríamos|iriam)\s+(?:(?:já|logo|ainda|também|só|apenas|agora|hoje|amanhã|depois|cedo|sempre|nunca|talvez|mesmo|sim|antes|ontem|anteontem|tarde|aqui|ali|lá|aí|cá|perto|longe|dentro|fora|adiante|atrás|assim|então|enfim|bem|muito|pouco|bastante|demais|quase|somente|inclusive|sobretudo|depressa|devagar|direto|quiçá|porventura|jamais|acaso|tampouco|sequer|aliás|ademais|outrossim|afinal|outrora|melhor|mais|menos|mal|pior|tanto|quanto|tão|quão|oxalá|todavia|contudo|entretanto|porém|portanto|pois|mormente|acolá|além|aquém|acima|abaixo|diante|defronte|detrás|algures|alhures|nenhures|deveras|assaz|mui|sobremaneira|sobremodo|debalde|decerto|não|nem|muitíssimo|pouquíssimo|cedíssimo|tardíssimo|destarte|dessarte|antanho|agorinha|cedinho|devagarinho|rapidinho|pertinho|rapidíssimo|pertíssimo|longíssimo|junto|online|breve|súbito|embora|afora|rápido|manso|quieto|sozinho|presencial|remoto|virtual|digital|híbrido|síncrono|assíncrono|lento|calmo|tranquilo|atento|discreto|sereno|alegre|focado|concentrado|motivado|animado|confiante|seguro|firme|gentil|cordial|disposto|decidido|empenhado|dedicado|comprometido|entusiasmado|preparado|interessado|empolgado|orgulhoso|agradecido|pontual|assíduo|aplicado|esforçado|caprichoso|zeloso|cuidadoso|atencioso|prestativo|solícito|diligente|metódico|organizado|proativo|colaborativo|participativo|receptivo|acolhedor|respeitoso|educado|prestável|comunicativo|tolerante|flexível|adaptável|resiliente|perseverante|determinado|corajoso|otimista|esperançoso|generoso|solidário|leal|fiel|honesto|íntegro|sincero|transparente|empático|compreensivo|diplomático|equilibrado|sensato|contagiante|inspirador|motivador|encorajador|incentivador|estimulante|revigorante|edificante|cativante|envolvente|fascinante|de\s+olhos\s+firmes|de\s+ouvidos\s+abertos|com\s+a\s+mente\s+leve|com\s+o\s+espírito\s+leve|sem\s+receio\s+nenhum|sem\s+temor\s+nenhum|com\s+toda\s+a\s+energia|com\s+muita\s+energia|com\s+bastante\s+energia|com\s+grande\s+energia|de\s+forma\s+enérgica|de\s+maneira\s+enérgica|de\s+forma\s+firme|de\s+forma\s+constante|de\s+forma\s+perseverante|de\s+forma\s+tenaz|de\s+forma\s+resoluta|de\s+maneira\s+determinada|com\s+muita\s+determinação|de\s+forma\s+determinada|com\s+grande\s+determinação|com\s+bastante\s+determinação|com\s+toda\s+a\s+determinação|de\s+maneira\s+empenhada|com\s+muito\s+empenho|de\s+forma\s+empenhada|com\s+bastante\s+empenho|de\s+maneira\s+esforçada|com\s+muito\s+esforço|de\s+forma\s+esforçada|com\s+grande\s+esforço|com\s+bastante\s+esforço|com\s+todo\s+o\s+esforço|de\s+maneira\s+apurada|com\s+muito\s+apuro|de\s+forma\s+apurada|com\s+grande\s+apuro|com\s+bastante\s+apuro|com\s+todo\s+o\s+apuro|de\s+maneira\s+requintada|com\s+muito\s+requinte|de\s+forma\s+requintada|com\s+grande\s+requinte|com\s+bastante\s+requinte|com\s+todo\s+o\s+requinte|de\s+maneira\s+fina|com\s+muita\s+fineza|de\s+forma\s+fina|com\s+grande\s+fineza|com\s+bastante\s+fineza|com\s+toda\s+a\s+fineza|de\s+maneira\s+sutil|de\s+maneira\s+elegante|de\s+maneira\s+distinta|de\s+maneira\s+sofisticada|de\s+maneira\s+refinada|de\s+maneira\s+polida|de\s+maneira\s+urbana|de\s+maneira\s+civilizada|de\s+maneira\s+graciosa|de\s+maneira\s+encantadora|de\s+maneira\s+carismática|de\s+maneira\s+magnética|de\s+maneira\s+fascinante|de\s+maneira\s+admirável|de\s+maneira\s+reverente|de\s+maneira\s+venerável|de\s+maneira\s+estimável|de\s+maneira\s+considerada|de\s+maneira\s+deferente|de\s+maneira\s+honrosa|com\s+muita\s+sutileza|com\s+muita\s+elegância|com\s+muita\s+distinção|com\s+muita\s+sofisticação|com\s+muito\s+refinamento|com\s+muita\s+polidez|com\s+muita\s+urbanidade|com\s+muita\s+civilidade|com\s+muita\s+graciosidade|com\s+muito\s+encantamento|com\s+muito\s+carisma|com\s+muito\s+magnetismo|com\s+muito\s+fascínio|com\s+muita\s+admiração|com\s+muita\s+reverência|com\s+muita\s+veneração|com\s+muita\s+estima|com\s+muita\s+consideração|com\s+muita\s+deferência|com\s+muita\s+honra|de\s+forma\s+sutil|de\s+forma\s+elegante|de\s+forma\s+distinta|de\s+forma\s+sofisticada|de\s+forma\s+refinada|de\s+forma\s+polida|de\s+forma\s+urbana|de\s+forma\s+civilizada|de\s+forma\s+graciosa|de\s+forma\s+encantadora|de\s+forma\s+carismática|de\s+forma\s+magnética|de\s+forma\s+fascinante|de\s+forma\s+admirável|de\s+forma\s+reverente|de\s+forma\s+venerável|de\s+forma\s+estimável|de\s+forma\s+considerada|de\s+forma\s+deferente|de\s+forma\s+honrosa|com\s+grande\s+sutileza|com\s+grande\s+elegância|com\s+grande\s+distinção|com\s+grande\s+sofisticação|com\s+grande\s+refinamento|com\s+grande\s+polidez|com\s+grande\s+urbanidade|com\s+grande\s+civilidade|com\s+grande\s+graciosidade|com\s+grande\s+encantamento|com\s+grande\s+carisma|com\s+grande\s+magnetismo|com\s+grande\s+fascínio|com\s+grande\s+admiração|com\s+grande\s+reverência|com\s+grande\s+veneração|com\s+grande\s+estima|com\s+grande\s+consideração|com\s+grande\s+deferência|com\s+grande\s+honra|com\s+bastante\s+sutileza|com\s+bastante\s+elegância|com\s+bastante\s+distinção|com\s+bastante\s+sofisticação|com\s+bastante\s+refinamento|com\s+bastante\s+polidez|com\s+bastante\s+urbanidade|com\s+bastante\s+civilidade|com\s+bastante\s+graciosidade|com\s+bastante\s+encantamento|com\s+bastante\s+carisma|com\s+bastante\s+magnetismo|com\s+bastante\s+fascínio|com\s+bastante\s+admiração|com\s+bastante\s+reverência|com\s+bastante\s+veneração|com\s+bastante\s+estima|com\s+bastante\s+consideração|com\s+bastante\s+deferência|com\s+bastante\s+honra|com\s+toda\s+a\s+sutileza|com\s+toda\s+a\s+elegância|com\s+toda\s+a\s+distinção|com\s+toda\s+a\s+sofisticação|com\s+todo\s+o\s+refinamento|com\s+toda\s+a\s+polidez|com\s+toda\s+a\s+urbanidade|com\s+toda\s+a\s+civilidade|com\s+toda\s+a\s+graciosidade|com\s+todo\s+o\s+encantamento|com\s+todo\s+o\s+carisma|com\s+todo\s+o\s+magnetismo|com\s+todo\s+o\s+fascínio|com\s+toda\s+a\s+admiração|com\s+toda\s+a\s+reverência|com\s+toda\s+a\s+veneração|com\s+toda\s+a\s+estima|com\s+toda\s+a\s+consideração|com\s+toda\s+a\s+deferência|com\s+toda\s+a\s+honra|de\s+coração\s+firme|de\s+sorriso\s+sereno|com\s+o\s+coração\s+firme|de\s+alma\s+firme|de\s+olhos\s+tranquilos|de\s+ouvidos\s+firmes|de\s+olhos\s+vivos|de\s+ouvidos\s+ligados|com\s+a\s+mente\s+focada|com\s+o\s+espírito\s+aberto|sem\s+receio\s+algum|sem\s+temor\s+algum|com\s+toda\s+a\s+disposição|com\s+muita\s+disposição|com\s+bastante\s+dedicação|com\s+grande\s+cuidado|de\s+forma\s+dedicada|de\s+maneira\s+dedicada|de\s+forma\s+cuidadosa|com\s+a\s+alma\s+serena|de\s+coração\s+disposto|de\s+sorriso\s+leve|com\s+o\s+coração\s+sereno|de\s+alma\s+serena|de\s+olhos\s+serenos|de\s+portas\s+abertas|de\s+coração\s+leve|de\s+alma\s+leve|com\s+a\s+cabeça\s+fria|com\s+o\s+coração\s+tranquilo|sem\s+pressa\s+nenhuma|sem\s+nenhuma\s+pressa|sob\s+hipótese\s+alguma|de\s+maneira\s+alguma|com\s+toda\s+a\s+atenção|com\s+muita\s+atenção|com\s+bastante\s+cuidado|com\s+todo\s+o\s+empenho|com\s+grande\s+empenho|de\s+forma\s+tranquila|de\s+forma\s+responsável|de\s+forma\s+comprometida|de\s+forma\s+aplicada|de\s+forma\s+primorosa|de\s+forma\s+esmerada|de\s+forma\s+minuciosa|de\s+maneira\s+tranquila|de\s+maneira\s+responsável|de\s+maneira\s+comprometida|de\s+maneira\s+aplicada|de\s+maneira\s+primorosa|de\s+maneira\s+esmerada|de\s+maneira\s+minuciosa|de\s+forma\s+calma|com\s+espírito\s+leve|de\s+peito\s+leve|de\s+braços\s+cruzados|de\s+olhos\s+bem\s+abertos|de\s+ouvidos\s+bem\s+abertos|com\s+a\s+mente\s+aberta|com\s+a\s+mente\s+tranquila|com\s+o\s+espírito\s+tranquilo|sem\s+pressa\s+alguma|sem\s+nenhuma\s+dúvida|com\s+toda\s+a\s+paciência|com\s+muita\s+paciência|com\s+bastante\s+atenção|com\s+todo\s+o\s+zelo|de\s+maneira\s+zelosa|com\s+muito\s+zelo|de\s+forma\s+zelosa|de\s+maneira\s+afincada|de\s+maneira\s+devotada|de\s+maneira\s+fervorosa|de\s+maneira\s+entusiasmada|de\s+maneira\s+animada|de\s+maneira\s+vigorosa|de\s+maneira\s+aguerrida|de\s+maneira\s+brava|de\s+maneira\s+corajosa|de\s+maneira\s+ousada|de\s+maneira\s+audaciosa|de\s+maneira\s+intrépida|de\s+maneira\s+destemida|de\s+maneira\s+firme|de\s+maneira\s+constante|de\s+maneira\s+perseverante|de\s+maneira\s+tenaz|de\s+maneira\s+resoluta|com\s+muito\s+afinco|com\s+muita\s+devoção|com\s+muito\s+fervor|com\s+muito\s+entusiasmo|com\s+muito\s+ânimo|com\s+muito\s+vigor|com\s+muita\s+garra|com\s+muita\s+bravura|com\s+muita\s+coragem|com\s+muita\s+ousadia|com\s+muita\s+audácia|com\s+muita\s+intrepidez|com\s+muito\s+destemor|com\s+muita\s+firmeza|com\s+muita\s+constância|com\s+muita\s+perseverança|com\s+muita\s+tenacidade|com\s+muita\s+resolução|de\s+forma\s+afincada|de\s+forma\s+devotada|de\s+forma\s+fervorosa|de\s+forma\s+entusiasmada|de\s+forma\s+animada|de\s+forma\s+vigorosa|de\s+forma\s+aguerrida|de\s+forma\s+brava|de\s+forma\s+corajosa|de\s+forma\s+ousada|de\s+forma\s+audaciosa|de\s+forma\s+intrépida|de\s+forma\s+destemida|com\s+grande\s+afinco|com\s+grande\s+devoção|com\s+grande\s+fervor|com\s+grande\s+entusiasmo|com\s+grande\s+ânimo|com\s+grande\s+vigor|com\s+grande\s+garra|com\s+grande\s+bravura|com\s+grande\s+coragem|com\s+grande\s+ousadia|com\s+grande\s+audácia|com\s+grande\s+intrepidez|com\s+grande\s+destemor|com\s+grande\s+firmeza|com\s+grande\s+constância|com\s+grande\s+perseverança|com\s+grande\s+tenacidade|com\s+grande\s+resolução|com\s+bastante\s+afinco|com\s+bastante\s+devoção|com\s+bastante\s+fervor|com\s+bastante\s+entusiasmo|com\s+bastante\s+ânimo|com\s+bastante\s+vigor|com\s+bastante\s+garra|com\s+bastante\s+bravura|com\s+bastante\s+coragem|com\s+bastante\s+ousadia|com\s+bastante\s+audácia|com\s+bastante\s+intrepidez|com\s+bastante\s+destemor|com\s+bastante\s+firmeza|com\s+bastante\s+constância|com\s+bastante\s+perseverança|com\s+bastante\s+tenacidade|com\s+bastante\s+resolução|com\s+todo\s+o\s+afinco|com\s+toda\s+a\s+devoção|com\s+todo\s+o\s+fervor|com\s+todo\s+o\s+entusiasmo|com\s+todo\s+o\s+ânimo|com\s+todo\s+o\s+vigor|com\s+toda\s+a\s+garra|com\s+toda\s+a\s+bravura|com\s+toda\s+a\s+coragem|com\s+toda\s+a\s+ousadia|com\s+toda\s+a\s+audácia|com\s+toda\s+a\s+intrepidez|com\s+todo\s+o\s+destemor|com\s+toda\s+a\s+firmeza|com\s+toda\s+a\s+constância|com\s+toda\s+a\s+perseverança|com\s+toda\s+a\s+tenacidade|com\s+toda\s+a\s+resolução|com\s+grande\s+zelo|de\s+forma\s+serena|com\s+o\s+coração\s+aberto|com\s+os\s+braços\s+abertos|com\s+muita\s+calma|com\s+bastante\s+calma|de\s+espírito\s+leve|sem\s+medo\s+nenhum|com\s+toda\s+a\s+confiança|com\s+muita\s+confiança|de\s+forma\s+confiante|com\s+toda\s+a\s+serenidade|de\s+boa\s+vontade|sem\s+medo\s+algum|com\s+muita\s+serenidade|de\s+maneira\s+leve|com\s+boa\s+vontade|com\s+muito\s+carinho|de\s+forma\s+carinhosa|com\s+toda\s+a\s+gentileza|de\s+forma\s+gentil|com\s+muita\s+gentileza|de\s+maneira\s+gentil|com\s+bastante\s+serenidade|com\s+bastante\s+carinho|de\s+maneira\s+carinhosa|com\s+muita\s+leveza|com\s+bastante\s+gentileza|com\s+muita\s+delicadeza|de\s+maneira\s+delicada|com\s+bastante\s+leveza|com\s+muita\s+ternura|de\s+maneira\s+terna|com\s+bastante\s+delicadeza|de\s+forma\s+delicada|com\s+bastante\s+ternura|de\s+forma\s+terna|com\s+muita\s+doçura|de\s+maneira\s+doce|com\s+bastante\s+doçura|de\s+forma\s+doce|com\s+muito\s+afeto|de\s+maneira\s+afetuosa|com\s+bastante\s+afeto|de\s+forma\s+afetuosa|com\s+todo\s+o\s+afeto|com\s+toda\s+a\s+doçura|com\s+grande\s+afeto|de\s+forma\s+afetiva|de\s+maneira\s+afetiva|com\s+grande\s+doçura|com\s+toda\s+a\s+ternura|com\s+grande\s+ternura|de\s+maneira\s+amorosa|com\s+muito\s+amor|de\s+forma\s+amorosa|com\s+grande\s+carinho|com\s+todo\s+o\s+amor|com\s+bastante\s+amor|com\s+grande\s+amor|com\s+toda\s+a\s+afeição|com\s+grande\s+afeição|com\s+muito\s+apreço|com\s+grande\s+apreço|de\s+maneira\s+calorosa|com\s+bastante\s+afeição|com\s+todo\s+o\s+apreço|com\s+bastante\s+apreço|de\s+forma\s+calorosa|de\s+maneira\s+acolhedora|com\s+muito\s+acolhimento|de\s+forma\s+acolhedora|com\s+grande\s+acolhimento|com\s+bastante\s+acolhimento|com\s+todo\s+o\s+acolhimento|de\s+maneira\s+receptiva|com\s+muita\s+receptividade|de\s+forma\s+receptiva|com\s+grande\s+receptividade|com\s+bastante\s+receptividade|com\s+toda\s+a\s+receptividade|de\s+maneira\s+hospitaleira|com\s+muita\s+hospitalidade|de\s+forma\s+hospitaleira|com\s+grande\s+hospitalidade|com\s+bastante\s+hospitalidade|com\s+toda\s+a\s+hospitalidade|de\s+maneira\s+cordial|com\s+muita\s+cordialidade|de\s+forma\s+cordial|com\s+grande\s+cordialidade|com\s+bastante\s+cordialidade|com\s+toda\s+a\s+cordialidade|de\s+maneira\s+amável|com\s+muita\s+amabilidade|de\s+forma\s+amável|com\s+grande\s+amabilidade|com\s+bastante\s+amabilidade|com\s+toda\s+a\s+amabilidade|de\s+maneira\s+simpática|de\s+maneira\s+afável|de\s+maneira\s+amigável|de\s+maneira\s+cortês|de\s+maneira\s+educada|de\s+maneira\s+generosa|de\s+maneira\s+bondosa|de\s+maneira\s+benevolente|de\s+maneira\s+altruísta|de\s+maneira\s+solidária|com\s+muita\s+simpatia|com\s+muita\s+afabilidade|com\s+muita\s+amigabilidade|com\s+muita\s+cortesia|com\s+muita\s+educação|com\s+muita\s+generosidade|com\s+muita\s+bondade|com\s+muita\s+benevolência|com\s+muito\s+altruísmo|com\s+muita\s+solidariedade|de\s+forma\s+simpática|de\s+forma\s+afável|de\s+forma\s+amigável|de\s+forma\s+cortês|de\s+forma\s+educada|de\s+forma\s+generosa|de\s+forma\s+bondosa|de\s+forma\s+benevolente|de\s+forma\s+altruísta|de\s+forma\s+solidária|com\s+grande\s+simpatia|com\s+grande\s+afabilidade|com\s+grande\s+amigabilidade|com\s+grande\s+cortesia|com\s+grande\s+educação|com\s+grande\s+generosidade|com\s+grande\s+bondade|com\s+grande\s+benevolência|com\s+grande\s+altruísmo|com\s+grande\s+solidariedade|com\s+bastante\s+simpatia|com\s+bastante\s+afabilidade|com\s+bastante\s+amigabilidade|com\s+bastante\s+cortesia|com\s+bastante\s+educação|com\s+bastante\s+generosidade|com\s+bastante\s+bondade|com\s+bastante\s+benevolência|com\s+bastante\s+altruísmo|com\s+bastante\s+solidariedade|com\s+toda\s+a\s+simpatia|com\s+toda\s+a\s+afabilidade|com\s+toda\s+a\s+amigabilidade|com\s+toda\s+a\s+cortesia|com\s+toda\s+a\s+educação|com\s+toda\s+a\s+generosidade|com\s+toda\s+a\s+bondade|com\s+toda\s+a\s+benevolência|com\s+todo\s+o\s+altruísmo|com\s+toda\s+a\s+solidariedade|de\s+maneira\s+prestativa|de\s+maneira\s+solícita|com\s+muita\s+prestatividade|com\s+muita\s+solicitude|de\s+forma\s+prestativa|de\s+forma\s+solícita|com\s+grande\s+prestatividade|com\s+grande\s+solicitude|com\s+bastante\s+prestatividade|com\s+bastante\s+solicitude|com\s+toda\s+a\s+prestatividade|com\s+toda\s+a\s+solicitude|de\s+maneira\s+diligente|com\s+muita\s+diligência|de\s+forma\s+diligente|com\s+grande\s+diligência|com\s+bastante\s+diligência|com\s+toda\s+a\s+diligência|de\s+maneira\s+caprichosa|de\s+maneira\s+organizada|de\s+maneira\s+pontual|de\s+maneira\s+metódica|de\s+maneira\s+rigorosa|de\s+maneira\s+criteriosa|de\s+maneira\s+cautelosa|de\s+maneira\s+prudente|de\s+maneira\s+sensata|de\s+maneira\s+equilibrada|de\s+maneira\s+ponderada|com\s+muito\s+capricho|com\s+muita\s+organização|com\s+muita\s+pontualidade|com\s+muito\s+método|com\s+muito\s+rigor|com\s+muito\s+critério|com\s+muita\s+cautela|com\s+muita\s+prudência|com\s+muita\s+sensatez|com\s+muito\s+equilíbrio|com\s+muita\s+ponderação|com\s+muita\s+tranquilidade|com\s+muita\s+responsabilidade|com\s+muito\s+compromisso|com\s+muita\s+aplicação|com\s+muito\s+primor|com\s+muito\s+esmero|com\s+muita\s+minúcia|de\s+forma\s+caprichosa|de\s+forma\s+organizada|de\s+forma\s+pontual|de\s+forma\s+metódica|de\s+forma\s+rigorosa|de\s+forma\s+criteriosa|de\s+forma\s+cautelosa|de\s+forma\s+prudente|de\s+forma\s+sensata|de\s+forma\s+equilibrada|de\s+forma\s+ponderada|com\s+grande\s+capricho|com\s+grande\s+organização|com\s+grande\s+pontualidade|com\s+grande\s+método|com\s+grande\s+rigor|com\s+grande\s+critério|com\s+grande\s+cautela|com\s+grande\s+prudência|com\s+grande\s+sensatez|com\s+grande\s+equilíbrio|com\s+grande\s+ponderação|com\s+grande\s+tranquilidade|com\s+grande\s+responsabilidade|com\s+grande\s+compromisso|com\s+grande\s+aplicação|com\s+grande\s+primor|com\s+grande\s+esmero|com\s+grande\s+minúcia|com\s+bastante\s+capricho|com\s+bastante\s+organização|com\s+bastante\s+pontualidade|com\s+bastante\s+método|com\s+bastante\s+rigor|com\s+bastante\s+critério|com\s+bastante\s+cautela|com\s+bastante\s+prudência|com\s+bastante\s+sensatez|com\s+bastante\s+equilíbrio|com\s+bastante\s+ponderação|com\s+bastante\s+tranquilidade|com\s+bastante\s+responsabilidade|com\s+bastante\s+compromisso|com\s+bastante\s+aplicação|com\s+bastante\s+primor|com\s+bastante\s+esmero|com\s+bastante\s+minúcia|com\s+todo\s+o\s+capricho|com\s+toda\s+a\s+organização|com\s+toda\s+a\s+pontualidade|com\s+todo\s+o\s+método|com\s+todo\s+o\s+rigor|com\s+todo\s+o\s+critério|com\s+toda\s+a\s+cautela|com\s+toda\s+a\s+prudência|com\s+toda\s+a\s+sensatez|com\s+todo\s+o\s+equilíbrio|com\s+toda\s+a\s+ponderação|com\s+toda\s+a\s+tranquilidade|com\s+toda\s+a\s+responsabilidade|com\s+todo\s+o\s+compromisso|com\s+toda\s+a\s+aplicação|com\s+todo\s+o\s+primor|com\s+todo\s+o\s+esmero|com\s+toda\s+a\s+minúcia|de\s+maneira\s+detalhada|com\s+muito\s+detalhe|de\s+forma\s+detalhada|com\s+grande\s+detalhe|com\s+bastante\s+detalhe|com\s+todo\s+o\s+detalhe|de\s+maneira\s+serena|de\s+forma\s+leve|de\s+peito\s+tranquilo|com\s+a\s+alma\s+leve|de\s+coração\s+tranquilo|de\s+olhos\s+atentos|de\s+ouvidos\s+atentos|com\s+a\s+mente\s+serena|com\s+o\s+espírito\s+sereno|sem\s+qualquer\s+pressa|sem\s+qualquer\s+dúvida|com\s+toda\s+a\s+dedicação|com\s+muita\s+dedicação|com\s+bastante\s+zelo|com\s+grande\s+dedicação|de\s+forma\s+paciente|de\s+maneira\s+paciente|de\s+forma\s+atenta|de\s+peito\s+sereno|com\s+a\s+alma\s+tranquila|de\s+coração\s+sereno|de\s+sorriso\s+aberto|com\s+o\s+coração\s+leve|de\s+alma\s+tranquila|em\s+boa\s+hora|na\s+hora\s+exata|no\s+momento\s+exato|em\s+momento\s+oportuno|custe\s+o\s+que\s+custar|por\s+bem\s+ou\s+por\s+mal|de\s+uma\s+forma\s+ou\s+de\s+outra|querendo\s+ou\s+não|gostando\s+ou\s+não|de\s+bom\s+humor|de\s+mau\s+humor|em\s+alto\s+e\s+bom\s+som|a\s+plenos\s+pulmões|de\s+peito\s+aberto|de\s+coração\s+aberto|com\s+toda\s+a\s+calma|com\s+calma|com\s+paciência|com\s+cuidado|de\s+mãos\s+dadas|de\s+braços\s+abertos|de\s+cabeça\s+erguida|de\s+olhos\s+fechados|com\s+todo\s+o\s+respeito|com\s+toda\s+a\s+certeza|com\s+todo\s+o\s+carinho|com\s+todo\s+o\s+cuidado|a\s+passos\s+largos|em\s+ritmo\s+acelerado|sem\s+sombra\s+de\s+dúvida|sem\s+medo\s+de\s+errar|por\s+via\s+de\s+regra|em\s+linhas\s+gerais|de\s+um\s+modo\s+geral|a\s+bem\s+da\s+verdade|em\s+última\s+análise|ao\s+pé\s+da\s+letra|com\s+os\s+pés\s+no\s+chão|de\s+vez\s+em\s+quando|daqui\s+a\s+pouco|o\s+quanto\s+antes|de\s+novo|em\s+breve|sem\s+dúvida|com\s+certeza|mais\s+tarde|de\s+imediato|por\s+enquanto|às\s+vezes|em\s+seguida|de\s+repente|por\s+acaso|sem\s+falta|com\s+urgência|de\s+pressa|pela\s+manhã|pela\s+tarde|à\s+noite|logo\s+mais|a\s+qualquer\s+momento|a\s+todo\s+momento|a\s+qualquer\s+hora|em\s+algum\s+momento|em\s+outro\s+momento|em\s+pouco\s+tempo|dentro\s+em\s+pouco|em\s+instantes|por\s+ora|por\s+agora|neste\s+momento|nesse\s+momento|ao\s+mesmo\s+tempo|de\s+tempos\s+em\s+tempos|de\s+quando\s+em\s+quando|de\s+hora\s+em\s+hora|a\s+qualquer\s+instante|de\s+qualquer\s+forma|de\s+qualquer\s+jeito|por\s+via\s+das\s+dúvidas|antes\s+de\s+mais\s+nada|de\s+uma\s+vez|desde\s+já|a\s+partir\s+de\s+agora|daqui\s+em\s+diante|de\s+agora\s+em\s+diante|de\s+hoje\s+em\s+diante|em\s+primeiro\s+lugar|em\s+segundo\s+lugar|por\s+fim|ao\s+final|no\s+final|a\s+seguir|de\s+propósito|sem\s+querer|por\s+engano|em\s+silêncio|em\s+voz\s+alta|em\s+voz\s+baixa|de\s+bom\s+grado|a\s+contragosto|em\s+geral|em\s+particular|em\s+especial|de\s+qualquer\s+maneira|de\s+qualquer\s+modo|em\s+todo\s+caso|de\s+todo\s+modo|de\s+antemão|com\s+antecedência|em\s+cima\s+da\s+hora|de\s+última\s+hora|sem\s+demora|de\s+pronto|a\s+tempo|de\s+manhã|de\s+tarde|de\s+noite|de\s+madrugada|ao\s+amanhecer|ao\s+entardecer|ao\s+anoitecer|aos\s+poucos|pouco\s+a\s+pouco|passo\s+a\s+passo|mais\s+uma\s+vez|outra\s+vez|de\s+uma\s+só\s+vez|de\s+vez|a\s+sério|de\s+verdade|para\s+valer|por\s+descuido|por\s+distração|a\s+todo\s+custo|por\s+completo|por\s+inteiro|em\s+definitivo|a\s+longo\s+prazo|a\s+curto\s+prazo|a\s+médio\s+prazo|em\s+contrapartida|em\s+compensação|ao\s+contrário|a\s+princípio|em\s+princípio|a\s+rigor|em\s+tese|na\s+prática|no\s+fundo|por\s+sorte|por\s+azar|por\s+pouco|em\s+excesso|em\s+demasia|à\s+vontade|a\s+pedido|no\s+dia\s+seguinte|ao\s+cair\s+da\s+noite|de\s+toda\s+sorte|a\s+toda\s+hora|a\s+todo\s+instante|a\s+qualquer\s+custo|a\s+qualquer\s+preço|a\s+qualquer\s+tempo|em\s+qualquer\s+caso|em\s+hipótese\s+alguma|de\s+forma\s+alguma|de\s+jeito\s+nenhum|na\s+hora\s+certa|no\s+momento\s+certo|em\s+tempo\s+hábil|a\s+todo\s+vapor|a\s+toda\s+velocidade|fora\s+de\s+hora|a\s+seu\s+tempo|no\s+devido\s+tempo|ao\s+longo\s+do\s+tempo|dia\s+após\s+dia|dia\s+a\s+dia|hora\s+após\s+hora|de\s+dia\s+em\s+dia|de\s+mês\s+em\s+mês|vez\s+por\s+outra|uma\s+vez\s+ou\s+outra|muitas\s+vezes|em\s+tempo\s+real|a\s+qualquer\s+minuto|de\s+hora\s+marcada|em\s+cima\s+do\s+lance|de\s+última\s+hora|a\s+todo\s+tempo|o\s+tempo\s+todo|em\s+qualquer\s+momento|de\s+instante\s+em\s+instante|de\s+minuto\s+em\s+minuto|de\s+segundo\s+em\s+segundo|em\s+questão\s+de\s+minutos|em\s+questão\s+de\s+segundos|num\s+piscar\s+de\s+olhos|de\s+súbito|de\s+chofre|de\s+improviso|de\s+surpresa|sem\s+aviso|de\s+caso\s+pensado|lado\s+a\s+lado|cara\s+a\s+cara|frente\s+a\s+frente|em\s+conjunto|em\s+parceria|de\s+perto|[a-zà-öø-ÿ]+mente)\s+){0,2}(?:chamar|digitar|teclar))(\s+(?:no|pelo|via)\s+(?:whatsapp|zap)\s+(?:a\s+|o\s+)?)(clara|rosa|vitória|vitoria|esperança|esperanca|marco)(?=\s+(?:(?:ontem|hoje|agora|cedo|depois|sobre|com|e|que|para|pra|por|no|na|durante)\b|amanhã(?![a-zà-öø-ÿ]))|[,.;!?]|\s*$)/gi,
    (_trecho, verbo: string, meio: string) => `${verbo}${meio}[nome removido]`,
  );
  // Objeto + sobrenome conhecido antes de verbo de pessoa ("carro
  // silva pediu retorno"): objeto não pede/diz/reclama, a cabeça só
  // pode ser sobrenome omitido. Instituição fica fora (pode aprovar/
  // responder) e estado puro ("carro silva ficou pronto") preserva.
  out = out.replace(
    new RegExp(
      `\\b([a-zà-öø-ÿ]{3,}(?:\\s+(?:de|da|do|das|dos|e)\\s+[a-zà-öø-ÿ]{2,}|\\s+[a-zà-öø-ÿ]{3,}){1,2})(?=\\s+${VERBO_PESSOA}\\b)`,
      'g',
    ),
    (nome) => (ehObjetoSobrenome(nome) ? '[nome removido]' : nome),
  );
  // Nome minúsculo composto antes de verbo de pessoa/estado ("mariana
  // silva aprovou", raro "zuleica quaresma ficou"); substantivo
  // comum/comercial na stoplist é preservado.
  out = out.replace(
    new RegExp(
      `\\b([a-zà-öø-ÿ]{3,}(?:\\s+(?:de|da|do|das|dos|e)\\s+[a-zà-öø-ÿ]{2,}|\\s+[a-zà-öø-ÿ]{3,}){1,3})(?=\\s+(?:${VERBO_PESSOA.slice(3, -1)}|ficou|está|esta|segue|continua|parece)(?![a-zà-öø-ÿ]))`,
      'g',
    ),
    // ehNomeRaro (não só ehNomeLivre): cabeça de sujeito comum
    // ("casa azul ficou", "banco central aprovou") bloqueia mesmo com
    // sobrenome coincidente; sobrenome coincidente após nome entra.
    // Cabeça ambígua com sobrenome ("clara/casa silva aprovou") entra
    // por ehNomeCabecaAmbigua, sem liberar sujeito comum.
    (nome) => (ehNomeRaro(nome) || ehNomeCabecaAmbigua(nome) ? '[nome removido]' : nome),
  );
  // Instituição/objeto + sobrenome conhecido com rótulo/vocativo de
  // pessoa ("cliente banco/carro silva, insatisfeito", "oi banco
  // silva,") redige mesmo com gênero concordante; rótulo/frase comum
  // sem sobrenome conhecido ("cliente banco central/carro novo")
  // preserva.
  out = out.replace(
    /\b(cliente|contato|responsável|responsavel|atendido|atendida|senhor|senhora|dona|doutor|doutora|paciente|assinante|aluno|aluna|oi|olá|ola|obrigado|obrigada)([,:]?\s+)([a-zà-öø-ÿ]{3,}(?:\s+(?:de|da|do|das|dos|e)\s+[a-zà-öø-ÿ]{2,}|\s+[a-zà-öø-ÿ]{3,}){1,2})(?=[,.;!?]|\s+(?:ficou|está|esta|segue|continua|pediu|disse|relatou|informou|reclamou|aprovou|respondeu)\b)/gi,
    (trecho, rotulo: string, meio: string, nome: string) =>
      ehCabecaComumSobrenome(nome) ? `${rotulo}${meio}[nome removido]` : trecho,
  );
  // Instituição/objeto + sobrenome conhecido antes de estado com
  // sentimento incompatível ("banco/conta silva ficou insatisfeita/o"): roda
  // antes do composto genérico, que só removeria o sobrenome e
  // deixaria a cabeça vazando.
  out = out.replace(
    new RegExp(
      `\\b([a-zà-öø-ÿ]{3,}(?:\\s+(?:de|da|do|das|dos|e)\\s+[a-zà-öø-ÿ]{2,}|\\s+[a-zà-öø-ÿ]{3,}){1,2})(?=\\s+(?:ficou|está|esta|segue|continua)\\s+(?:${INTENSIFICADOR_SENTIMENTO}\\s+)?(${SENTIMENTO_PESSOA})\\b)`,
      'g',
    ),
    (trecho, nome: string, sentimento: string) =>
      ehCabecaComumSobrenomeGeneroDivergente(nome, sentimento) ? '[nome removido]' : trecho,
  );
  // Concordante puro segue preservado, mas aposto de pessoa depois do
  // sentimento ("banco silva, insatisfeito, cliente antigo"), verbo
  // exclusivamente de pessoa ("..., chorou na ligação") ou — só com
  // cabeça objeto, que não pede/reclama — continuação com verbo de
  // pessoa ("carro silva, insatisfeito e pediu retorno") provam
  // pessoa sem NER. Instituição + pediu/reclamou segue preservada:
  // banco/loja podem pedir e reclamar como organização.
  out = out.replace(
    new RegExp(
      `(^|[.!?:,]\\s+)([A-Za-zÀ-ÖØ-öø-ÿ]{3,}(?:\\s+(?:de|da|do|das|dos|e)\\s+[A-Za-zÀ-ÖØ-öø-ÿ]{2,}|\\s+[A-Za-zÀ-ÖØ-öø-ÿ]{3,}){1,2})(?=,\\s+(?:${INTENSIFICADOR_SENTIMENTO}\\s+)?${SENTIMENTO_PESSOA}\\b(?:\\s+com\\s+[^,.;]{1,40})?(?:,\\s+(?:cliente|titular|contato|responsável|responsavel|atendido|atendida|chorou|desabafou|xingou|gritou)\\b|\\s+e\\s+(?:chorou|desabafou|xingou|gritou)\\b))`,
      'g',
    ),
    (trecho, prefixo: string, nome: string) =>
      ehCabecaComumSobrenome(nome) ? `${prefixo}[nome removido]` : trecho,
  );
  out = out.replace(
    new RegExp(
      `(^|[.!?:,]\\s+)([A-Za-zÀ-ÖØ-öø-ÿ]{3,}(?:\\s+(?:de|da|do|das|dos|e)\\s+[A-Za-zÀ-ÖØ-öø-ÿ]{2,}|\\s+[A-Za-zÀ-ÖØ-öø-ÿ]{3,}){1,2})(?=,\\s+(?:${INTENSIFICADOR_SENTIMENTO}\\s+)?${SENTIMENTO_PESSOA}\\b(?:\\s+com\\s+[^,.;]{1,40})?\\s+e\\s+(?:pediu|reclamou|quer|aguarda|solicitou|exigiu|disse|relatou|informou)\\b)`,
      'g',
    ),
    (trecho, prefixo: string, nome: string) =>
      ehObjetoSobrenome(nome) ? `${prefixo}[nome removido]` : trecho,
  );
  // Nome composto solto (raro incluso) no início/rótulo, antes de
  // cláusula de sentimento/cliente ("zuleica quaresma, insatisfeita");
  // cabeça comercial/comum na stoplist preserva o segmento, salvo
  // instituição/objeto + sobrenome conhecido com gênero incompatível
  // ou contexto forte (cliente/dois sobrenomes).
  out = out.replace(
    new RegExp(
      `(^|[.!?:,]\\s+)([A-Za-zÀ-ÖØ-öø-ÿ]{3,}(?:\\s+(?:de|da|do|das|dos|e)\\s+[A-Za-zÀ-ÖØ-öø-ÿ]{2,}|\\s+[A-Za-zÀ-ÖØ-öø-ÿ]{3,}){1,2})(?=,\\s+((?:${INTENSIFICADOR_SENTIMENTO}\\s+)?${SENTIMENTO_PESSOA}|cliente(?:\\s+(?:${INTENSIFICADOR_SENTIMENTO}\\s+)?${SENTIMENTO_PESSOA})?)\\b)`,
      'g',
    ),
    (trecho, prefixo: string, nome: string, clausula: string) =>
      ehNomeRaro(nome) ||
      ehNomeCabecaAmbigua(nome) ||
      ehCabecaComumSobrenomeGeneroDivergente(nome, clausula)
        ? `${prefixo}[nome removido]`
        : trecho,
  );
  // Prenome ambíguo solto antes de cláusula de sentimento/cliente
  // ("clara, insatisfeita", "clara, muito revoltada"); cabeça comum
  // ("casa, insatisfeita") não. Sentimento ampliado/intensificado
  // prova pessoa como (in)satisfeito.
  out = out.replace(
    new RegExp(
      `(^|[.!?:,]\\s+)(clara|rosa|vitória|vitoria|esperança|esperanca|marco)(?=,\\s+(?:(?:${INTENSIFICADOR_SENTIMENTO}\\s+)?${SENTIMENTO_PESSOA}|cliente(?:\\s+(?:${INTENSIFICADOR_SENTIMENTO}\\s+)?${SENTIMENTO_PESSOA})?)\\b)`,
      'gi',
    ),
    '$1[nome removido]',
  );
  // Prenome comum solto: com sobrenome válido (cláusula seguinte é
  // preservada), vocativo/saudação ou verbo de pessoa/estado.
  out = out.replace(
    /\b([A-Za-zÀ-ÖØ-öø-ÿ]{3,}(?:\s+(?:de|da|do|das|dos|e)\s+[A-Za-zÀ-ÖØ-öø-ÿ]{2,}|\s+[A-Za-zÀ-ÖØ-öø-ÿ]{3,}){1,3})\b/g,
    (trecho) => {
      const tokens = trecho.split(/\s+/);
      if (!PRENOMES_COMUNS.has(tokens[0].toLowerCase())) return trecho;
      let consumed = 1;
      let surnames = 0;
      while (consumed < tokens.length) {
        const token = tokens[consumed].toLowerCase();
        if (ADDRESS_PARTICLES.has(token)) {
          const next = tokens[consumed + 1]?.toLowerCase();
          if (
            !next ||
            ((SOBRENOME_STOP.has(next) || NOME_LIVRE_STOP.has(next)) &&
              !SOBRENOME_COINCIDE_STOP.has(next))
          ) {
            break;
          }
          consumed += 2;
          surnames += 1;
        } else if (
          (SOBRENOME_STOP.has(token) || NOME_LIVRE_STOP.has(token)) &&
          !SOBRENOME_COINCIDE_STOP.has(token)
        ) {
          break;
        } else {
          consumed += 1;
          surnames += 1;
        }
      }
      if (surnames === 0) return trecho;
      const rest = tokens.slice(consumed).join(' ');
      return rest ? `[nome removido] ${rest}` : '[nome removido]';
    },
  );
  out = out.replace(
    /\b(oi|olá|ola|bom dia|boa tarde|boa noite|obrigado|obrigada|att\.?|atenciosamente)([,:]?\s+)([a-zà-öø-ÿ]{3,})\b/gi,
    (trecho, saudacao: string, meio: string, nome: string) =>
      PRENOMES_COMUNS.has(nome.toLowerCase()) ? `${saudacao}${meio}[nome removido]` : trecho,
  );
  // Vocativo de nome raro exige pontuação ("oi zuleica,", "obrigado,
  // xerxes."); vocativo genérico na stoplist é preservado.
  out = out.replace(
    /\b(oi|olá|ola|bom dia|boa tarde|boa noite|obrigado|obrigada|att\.?|atenciosamente)([,:]?\s+)([a-zà-öø-ÿ]{3,})(?=[,.;!?]|\s*$)/gi,
    (trecho, saudacao: string, meio: string, nome: string) =>
      (ehNomeRaro(nome) && !ehDescritorComum(nome.toLowerCase())) ||
      PRENOMES_AMBIGUOS.has(nome.toLowerCase()) ||
      SOBRENOMES_COMUNS.has(nome.toLowerCase())
        ? `${saudacao}${meio}[nome removido]`
        : trecho,
  );
  // Prenome ambíguo único só antes de verbo de pessoa ("clara
  // aprovou"); antes de estado é adjetivo comum ("resposta clara
  // ficou", "cor rosa ficou") e segue preservado neste caminho.
  out = out.replace(
    new RegExp(
      `\\b(clara|rosa|vitória|vitoria|esperança|esperanca|marco)(?=\\s+${VERBO_PESSOA}\\b)`,
      'gi',
    ),
    '[nome removido]',
  );
  // Estado só com sentimento de pessoa logo depois e cabeça no
  // início/rótulo ("clara ficou insatisfeita", "a rosa ficou muito
  // revoltada"); adjetivo comum não tem esse fecho.
  out = out.replace(
    new RegExp(
      `(^|[.!?:,]\\s+)((?:a|o)\\s+)?(clara|rosa|vitória|vitoria|esperança|esperanca|marco)(?=\\s+(?:ficou|está|esta|segue|continua)\\s+(?:${INTENSIFICADOR_SENTIMENTO}\\s+)?${SENTIMENTO_PESSOA}\\b)`,
      'gi',
    ),
    '$1$2[nome removido]',
  );
  // Prenome único (comum ou raro) antes de verbo de pessoa/estado;
  // sujeito comum na stoplist ("sistema respondeu") é preservado.
  out = out.replace(
    new RegExp(
      `\\b([A-Za-zÀ-ÖØ-öø-ÿ]{3,})(?=\\s+(?:${VERBO_PESSOA.slice(3, -1)}|ficou|está|esta|segue|continua|parece)(?![a-zà-öø-ÿ]))`,
      'g',
    ),
    // Descritor solto antes de verbo ("carro híbrido pediu") não é
    // prenome raro; sobrenome conhecido com sufixo ("prado pediu") é.
    (nome) =>
      PRENOMES_COMUNS.has(nome.toLowerCase()) ||
      SOBRENOMES_COMUNS.has(nome.toLowerCase()) ||
      (ehNomeRaro(nome) && !ehDescritorComum(nome.toLowerCase()))
        ? '[nome removido]'
        : nome,
  );
  const lugarCap =
    '[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+(?:\\s+(?:de|da|do|das|dos|e)\\s+[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+|\\s+[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+){0,2}';
  out = out.replace(
    new RegExp(
      `\\b([Mm]oro|[Mm]ora|[Mm]oramos|[Rr]esido|[Rr]eside|[Ee]ntregar|[Ee]ntrega|[Ee]ntregue|[Rr]etirar|[Cc]oleta|[Ee]ndereço|[Ee]ndereco)(\\s+(?:é|eh|fica|está|esta)\\s+|\\s+)(em|no|na|nos|nas)(\\s+)(${lugarCap})`,
      'g',
    ),
    '$1$2$3$4[endereço removido]',
  );
  out = out.replace(
    /\b(moro|mora|moramos|resido|reside|entregar|entrega|entregue)(\s+)(em|no|na)(\s+)([a-zà-öø-ÿ]{3,})(?=\s+e\s+|[,.;]|\s*$)/gi,
    (trecho, verbo: string, e1: string, prep: string, e2: string, lugar: string) =>
      ['casa', 'apartamento', 'prédio', 'predio', 'mãos', 'maos'].includes(lugar.toLowerCase())
        ? trecho
        : `${verbo}${e1}${prep}${e2}[endereço removido]`,
  );
  out = out.replace(
    new RegExp(`\\b([Bb]airro)(\\s+)(${lugarCap})`, 'g'),
    '$1$2[endereço removido]',
  );
  out = out.replace(
    /\b(bairro)(\s+)([a-zà-öø-ÿ]{3,})(?=[,.;]|\s+e\s+|\s*$)/gi,
    '$1$2[endereço removido]',
  );
  out = out.replace(
    new RegExp(
      '\\b(moro|mora|moramos|resido|reside|entregar|entrega|entregue|retirar|coleta|fica)(\\s+)' +
        REFERENCE_PHRASE.source.slice(1),
      'giu',
    ),
    '$1$2[endereço removido]',
  );
  out = out.replace(
    new RegExp(
      `\\b(referência|referencia)(\\s*:\\s*)([^,.;]*\\b(?:portão|portao|próximo|proximo|perto|em\\s+frente|ao\\s+lado|${REFERENCE_LANDMARK.slice(3, -1)})(?![\\p{L}])[^,.;]*)`,
      'giu',
    ),
    '$1$2[endereço removido]',
  );
  return out;
}

export function redactBasicPii(text: string): string {
  // Nome com gatilho e endereço sem número: reaproveita os spans
  // PERSON/ADDRESS do recognizer BR (regra de gatilho/contexto, não NER).
  // Nome/endereço livres com contexto forte: heurística local abaixo.
  // Sem isto, os consumidores vivos (WhatsApp/e-mail) vazavam o que o
  // recognizer já detectava, pois ele não tinha chamador de produção.
  let comNomeEndereco = text;
  const spans = detectPiiBr(text).filter(
    (span) => span.entity === 'PERSON' || span.entity === 'ADDRESS',
  );
  const redactions = spans
    .flatMap((span) =>
      span.entity === 'ADDRESS'
        ? expandAddressSpan(text, span)
        : [{ start: span.start, end: span.end, marker: '[nome removido]' }],
    )
    .sort((a, b) => a.start - b.start || b.end - a.end)
    .reduce<RedactionSpan[]>((kept, span) => {
      if (kept.length === 0 || span.start >= kept[kept.length - 1].end) {
        kept.push(span);
      }
      return kept;
    }, []);
  for (const span of [...redactions].reverse()) {
    comNomeEndereco = `${comNomeEndereco.slice(0, span.start)}${span.marker}${comNomeEndereco.slice(span.end)}`;
  }
  comNomeEndereco = redactNomeEnderecoLivre(comNomeEndereco);
  return (
    comNomeEndereco
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[e-mail removido]')
      // CNPJ/CPF formatados e cartão antes dos padrões genéricos de dígitos.
      .replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, '[cnpj removido]')
      .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[cpf removido]')
      // CNPJ/CPF digitados com espaços entre os grupos.
      .replace(/\b\d{2} \d{3} \d{3} \d{4} \d{2}\b/g, '[cnpj removido]')
      .replace(/\b\d{3} \d{3} \d{3} \d{2}\b/g, '[cpf removido]')
      // Cartão agrupado (4-4-4-4 e Amex 4-6-5) antes do telefone.
      .replace(/\b(?:\d{4}[- ]){3}\d{4}\b/g, '[cartão removido]')
      .replace(/\b\d{4}[- ]\d{6}[- ]\d{5}\b/g, '[cartão removido]')
      // CNPJ (14) sem formatação antes do cartão contínuo de 13–19 dígitos.
      .replace(/\b\d{14}\b/g, '[cnpj removido]')
      .replace(/\b\d{13,19}\b/g, '[cartão removido]')
      // CPF (11) sem formatação, como sequência isolada de dígitos.
      .replace(/\b\d{11}\b/g, '[cpf removido]')
      .replace(/\b\d{5}-\d{3}\b/g, '[cep removido]')
      .replace(
        /\b(?:rua|avenida|av\.|rodovia|estrada|alameda|travessa)\s+[^,;\n]{2,60}?[,\s]+(?:n[ºo.]?\s*)?\d{1,6}\b/gi,
        '[endereço removido]',
      )
      .replace(
        /(?:\+?55[- ]?)?(?:\(\d{2}\)\s?|\d{2}[- ])?9?\d{4}[- ]\d{4}\b/g,
        '[telefone removido]',
      )
  );
}

/** Redige PII, normaliza espaços e aplica teto com reticências. */
export function capRedactedText(text: string, maxLength: number): string {
  const redacted = redactBasicPii(text).replace(/\s+/g, ' ').trim();
  return redacted.length > maxLength ? `${redacted.slice(0, maxLength - 3)}...` : redacted;
}

function normalize(text: string): string {
  return redactBasicPii(text).replace(/\s+/g, ' ').trim();
}

interface Sentence {
  role: ConversationRole;
  text: string;
  order: number;
  relevance: number;
}

function splitSentences(message: ConversationMessage, order: number): Sentence[] {
  return normalize(message.text)
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 12)
    .map((rawText, index) => {
      // Highlight/actionItem são verbatim: sem teto, uma sentença gigante
      // (transcript colado) vira resumo gigante e PII residual em massa.
      const text = rawText.length > 280 ? `${rawText.slice(0, 277)}...` : rawText;
      let relevance = message.role === 'cliente' ? 1 : 0;
      for (const [pattern, weight] of TOPIC_WEIGHTS) {
        if (pattern.test(text)) relevance += weight;
      }
      relevance += Math.abs(analyzeCalibratedPtBrSentiment(text).score);
      return { role: message.role, text, order: order * 100 + index, relevance };
    });
}

export function analyzeConversationPtBr(
  messages: readonly ConversationMessage[],
  options: ConversationAnalysisOptions = {},
): ConversationAnalysis {
  const maxHighlights = Math.min(5, Math.max(1, options.maxHighlights ?? 3));
  const analyzable = messages.filter(
    (message) => message.role !== 'sistema' && message.text.trim().length > 0,
  );

  const counts: Record<ConversationSentiment, number> = {
    POSITIVE: 0,
    NEUTRAL: 0,
    NEGATIVE: 0,
  };
  const matched = new Set<string>();
  const customerScores: number[] = [];
  let score = 0;
  let withMarkers = 0;

  for (const message of analyzable) {
    const result = analyzeCalibratedPtBrSentiment(message.text);
    counts[result.sentiment] += 1;
    if (message.role === 'cliente') customerScores.push(result.score);
    score += result.score * (message.role === 'cliente' ? 2 : 1);
    if (result.matchedColloquialisms.length > 0) withMarkers += 1;
    for (const tag of result.matchedColloquialisms) matched.add(tag);
  }

  const seen = new Set<string>();
  const sentences = analyzable
    .flatMap((message, index) => splitSentences(message, index))
    .filter((sentence) => {
      const key = sentence.text.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  const highlights = [...sentences]
    .sort((a, b) => b.relevance - a.relevance || a.order - b.order)
    .slice(0, maxHighlights)
    .sort((a, b) => a.order - b.order);

  const actionItems = sentences
    .filter((sentence) => ACTION_PATTERNS.some((pattern) => pattern.test(sentence.text)))
    .slice(0, 5)
    .map((sentence) => sentence.text);

  const matchedColloquialisms = [...matched];

  let sentimentTrend: ConversationAnalysis['sentimentTrend'] = 'SEM_DADOS';
  if (customerScores.length >= 2) {
    const middle = Math.floor(customerScores.length / 2);
    const average = (values: number[]) =>
      values.reduce((sum, value) => sum + value, 0) / values.length;
    const delta = average(customerScores.slice(middle)) - average(customerScores.slice(0, middle));
    // Faixa morta: variação média de até meio marcador é ruído de uma
    // mensagem, não tendência — e PIORANDO alimenta urgência ALTA.
    sentimentTrend = delta > 0.5 ? 'MELHORANDO' : delta < -0.5 ? 'PIORANDO' : 'ESTAVEL';
  }

  const topics = TOPIC_PATTERNS.map(([topic, pattern]) => ({
    topic,
    messageCount: analyzable.filter((message) => pattern.test(message.text)).length,
  }))
    .filter((entry) => entry.messageCount > 0)
    .sort((a, b) => b.messageCount - a.messageCount || a.topic.localeCompare(b.topic));

  const lastAgentIndex = analyzable.reduce(
    (last, message, index) => (message.role === 'atendente' ? index : last),
    -1,
  );
  const openQuestions = analyzable
    .filter(
      (message, index) =>
        index > lastAgentIndex && message.role === 'cliente' && message.text.includes('?'),
    )
    .slice(0, 5)
    .map((message) => capRedactedText(message.text, 280));

  const risks = matchedColloquialisms.filter((tag) => RISK_TAGS.has(tag));
  const urgency: ConversationAnalysis['urgency'] =
    risks.includes('risco_churn') || (sentimentTrend === 'PIORANDO' && score < 0)
      ? 'ALTA'
      : risks.length > 0 || score < 0
        ? 'MEDIA'
        : 'BAIXA';

  const suggestedNextStep =
    urgency === 'ALTA'
      ? 'Priorizar contato imediato com o cliente para conter o risco detectado.'
      : openQuestions.length > 0
        ? 'Responder as perguntas em aberto do cliente.'
        : actionItems.length > 0
          ? 'Executar os itens de ação extraídos da conversa.'
          : 'Sem pendência detectada; manter acompanhamento normal.';

  return {
    // Teto total além do teto por highlight: 5 trechos verbatim não viram
    // resumo/timeline sem bound na persistência/exibição.
    summary:
      highlights.length === 0
        ? 'Sem conteúdo analisável na conversa.'
        : capRedactedText(
            highlights
              .map(
                (sentence) =>
                  `${sentence.role === 'cliente' ? 'Cliente' : 'Atendente'}: ${sentence.text}`,
              )
              .join(' '),
            900,
          ),
    sentiment: score < 0 ? 'NEGATIVE' : score > 0 ? 'POSITIVE' : 'NEUTRAL',
    score,
    messageCount: analyzable.length,
    counts,
    sentimentCoverage: analyzable.length === 0 ? 0 : withMarkers / analyzable.length,
    sentimentTrend,
    topics,
    highlights: highlights.map((sentence) => sentence.text),
    actionItems,
    matchedColloquialisms,
    risks,
    urgency,
    openQuestions,
    suggestedNextStep,
  };
}
