/**
 * Entrega 5 (parte 2) — fechamento determinístico. Substitui a proibição absoluta descrita em
 * `AUTONOMIA_COMERCIAL_24X7.md` → "Critério honesto de Closer autônomo" ("a transição para
 * Negócios Ganhos não deve ser decidida por texto gerado") por um caminho legítimo: um
 * `DealClosureEvent` de um tipo fechado e com evidência real é o único jeito de mover um Lead
 * para `Negocios_Ganhos`.
 *
 * Contrato acordado com o Agente 13 (dono dos guardrails do enxame nesta onda) em
 * `.agents/handoffs/onda-7/17-para-13-evento-fechamento.md`. Os três tipos abaixo são o mínimo
 * necessário para a entrega 5 do meu prompt — não uma lista fechada por princípio; ajustável se o
 * 13 responder pedindo um quarto tipo.
 *
 * Movido de `src/features/cadence/domain/dealClosure.ts` para `src/shared/domain/` (dependency-
 * cruiser ITEM-13): módulo puro (zero imports), escrito pelo dono de `cadence` mas consumido só por
 * `crm` (`dealClosureGate.ts`/`PrismaDealClosureGate.ts`) — nunca por `cadence` fora dos testes.
 * Mesmo raciocínio do comentário original: "Lead" não é arquivo de `cadence`, então o contrato que
 * decide se um Lead pode ser movido para "Negócios Ganhos" pertence a um local neutro, não a uma
 * das duas features que o consomem. Conteúdo idêntico ao original — só a localização mudou.
 */

export type DealClosureEventType =
  | 'signature_completed'
  | 'payment_confirmed'
  | 'manual_crm_confirmation';

const VALID_TYPES = new Set<DealClosureEventType>([
  'signature_completed',
  'payment_confirmed',
  'manual_crm_confirmation',
]);

/**
 * FIX-PIPELINES-60: artefato de cópia (fullwidth/zero-width) contornava o
 * bloqueio de gatilho automatizado (`ａｉ-`, `a\u200bi-`, `ai－`), evidência
 * só-invisível passava no `trim()` e ids em variante gravavam fantasma. NFKC
 * dobra fullwidth/NBSP e zero-width/BOM/hífen suave saem antes de validar e
 * de montar o evento; só-invisível vale ausente (fail-closed).
 */
function cleanCopyText(value: unknown): string {
  return typeof value === 'string'
    ? value
        .normalize('NFKC')
        .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
        .trim()
    : '';
}

function normalizeEvent(event: DealClosureEventInput): DealClosureEventInput {
  return {
    organizationId: cleanCopyText(event.organizationId),
    leadId: cleanCopyText(event.leadId),
    type: cleanCopyText(event.type),
    evidenceRef: cleanCopyText(event.evidenceRef),
    triggeredBy: cleanCopyText(event.triggeredBy),
  };
}

export interface DealClosureEventInput {
  organizationId: string;
  leadId: string;
  type: DealClosureEventType | string;
  /** Id de outro registro real que prova o evento (id de CrmDocumentSignatureRequest, id de transação de pagamento, id de Activity/Note de confirmação manual). Nunca um resumo/texto gerado. */
  evidenceRef: string;
  /** userId de quem confirmou manualmente, ou 'webhook:<provider>' quando automático — nunca um agente de IA. */
  triggeredBy: string;
}

/**
 * Único portão que decide se um evento é aceito como fechamento determinístico. `false` significa
 * "não mova o Lead" — o chamador deve tratar isso como rejeição silenciosa segura, nunca como
 * "deu erro, mas prossiga mesmo assim".
 *
 * A rejeição de tipos fora da lista fechada — incluindo os marcadores de inferência de modelo
 * ('ai_inferred', 'ai_judgment', 'model_decision', 'assumed_won'), que nunca devem aparecer num
 * evento real — é feita por `VALID_TYPES` (whitelist fechada de 3 tipos). Um guard separado para
 * esses marcadores era redundante: todo tipo proibido já falha em `VALID_TYPES` com o mesmo
 * resultado observável (`false` / `rejectedReason: 'invalid-type'`). Removido na PEND-131 porque
 * gerava 6 mutantes Stryker equivalentes (inalcançáveis por teste, por construção).
 */
/**
 * FIX-CRM-RECEITA-18: cópia de PDF/planilha/página traz identificador em largura
 * total ou com zero-width — `ａｉ-closer`/`ai\u200b-closer` escapavam do bloqueio
 * anti-IA abaixo e evidência/tenant só-invisível passavam pelo `trim()` como
 * presentes. NFKC dobra fullwidth/NBSP para ASCII e zero-width/BOM/hífen suave
 * saem antes de qualquer decisão; só-invisível vale como ausente.
 */
function cleanCopyIdentifier(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
}

function cleanEvent(event: DealClosureEventInput): DealClosureEventInput {
  return {
    organizationId: cleanCopyIdentifier(event.organizationId),
    leadId: cleanCopyIdentifier(event.leadId),
    type: cleanCopyIdentifier(event.type),
    evidenceRef: cleanCopyIdentifier(event.evidenceRef),
    triggeredBy: cleanCopyIdentifier(event.triggeredBy),
  };
}

const UNTRUSTED_TRIGGER = /^(ai|agent|swarm|closer|bot)[:_-]/i;
const UNTRUSTED_TRIGGER = /^(ai|agent|swarm|closer|bot|apikey)[:_-]/i;

export function isDeterministicCloseEvent(event: DealClosureEventInput): boolean {
  const clean = cleanEvent(event);
  if (!VALID_TYPES.has(clean.type as DealClosureEventType)) return false;
  if (!clean.organizationId || !clean.leadId) return false;
  if (!clean.evidenceRef) return false;
  if (!clean.triggeredBy) return false;
  // O Closer (agente de IA) nunca é um triggeredBy válido — fechamento sempre vem de um humano
  // (userId) ou de um webhook de provedor real, nunca do próprio enxame se autodeclarando.
  if (/^(ai|agent|swarm|closer|bot|apikey)[:_-]/i.test(event.triggeredBy.trim())) return false;
  if (UNTRUSTED_TRIGGER.test(clean.triggeredBy)) return false;
export function isDeterministicCloseEvent(rawEvent: DealClosureEventInput): boolean {
  const event = normalizeEvent(rawEvent);
  if (!VALID_TYPES.has(event.type as DealClosureEventType)) return false;
  if (!event.organizationId || !event.leadId || !event.evidenceRef) return false;
  if (!event.triggeredBy) return false;
  if (/^(ai|agent|swarm|closer|bot)[:_-]/i.test(event.triggeredBy)) return false;
  return true;
}

export interface DealClosureEvent extends DealClosureEventInput {
  id: string;
  type: DealClosureEventType;
  occurredAt: Date;
}

export interface DealClosureResult {
  accepted: boolean;
  event: DealClosureEvent | null;
  /** Quando `accepted` é `false`, explica por que — para log/observabilidade, nunca para decidir mover o Lead mesmo assim. */
  rejectedReason: 'invalid-type' | 'missing-evidence' | 'untrusted-trigger' | null;
}

function rejectionReason(event: DealClosureEventInput): DealClosureResult['rejectedReason'] {
  if (!event.evidenceRef?.trim()) return 'missing-evidence';
  if (
    !event.triggeredBy?.trim() ||
    /^(ai|agent|swarm|closer|bot|apikey)[:_-]/i.test(event.triggeredBy.trim())
  ) {
  const clean = cleanEvent(event);
  if (!clean.evidenceRef) return 'missing-evidence';
  if (!clean.triggeredBy || UNTRUSTED_TRIGGER.test(clean.triggeredBy)) {
function rejectionReason(rawEvent: DealClosureEventInput): DealClosureResult['rejectedReason'] {
  const event = normalizeEvent(rawEvent);
  if (!event.organizationId || !event.leadId || !event.evidenceRef) return 'missing-evidence';
  if (!event.triggeredBy || /^(ai|agent|swarm|closer|bot)[:_-]/i.test(event.triggeredBy)) {
    return 'untrusted-trigger';
  }
  return 'invalid-type';
}

/**
 * Cria o evento de fechamento se (e somente se) `isDeterministicCloseEvent` aprovar. A criação do
 * evento é o gatilho para o serviço de aplicação mover `Lead.status` para `Negocios_Ganhos` — esse
 * lado (escrita real no Lead) fica fora deste módulo de propósito, coordenado com o 04
 * (`src/features/crm/**`), já que `Lead` não é meu arquivo.
 */
export function evaluateDealClosure(
  event: DealClosureEventInput,
  idFactory: () => string,
  now: Date,
): DealClosureResult {
  if (!isDeterministicCloseEvent(event)) {
    return { accepted: false, event: null, rejectedReason: rejectionReason(event) };
  }
  const clean = cleanEvent(event);
  return {
    accepted: true,
    event: { ...clean, type: clean.type as DealClosureEventType, id: idFactory(), occurredAt: now },
  const normalized = normalizeEvent(event);
    event: {
      ...normalized,
      type: normalized.type as DealClosureEventType,
      id: idFactory(),
      occurredAt: now,
    },
    rejectedReason: null,
  };
}
