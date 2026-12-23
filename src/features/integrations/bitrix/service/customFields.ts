import { logger } from '../../../../lib/logger.js';
import { BITRIX_FIELD_MAP, type BitrixFieldMapping } from '../bitrixFieldMap.js';
import { callBitrix } from './client.js';

export type BitrixEntityKind = 'lead' | 'deal';

interface EnumTranslation {
  idToText: Map<string, string>;
  textToId: Map<string, string>; // chave: texto em minúsculas/trim
}

interface BitrixFieldDefRaw {
  type?: string;
  items?: Array<{ ID: string; VALUE: string }>;
}

interface FieldMapsCacheEntry {
  webhookUrl: string;
  entity: BitrixEntityKind;
  maps: Map<string, EnumTranslation>; // chave: código UF_CRM_*
  fetchedAt: number;
}

// Reconfiguração de campo custom no admin do Bitrix é rara o bastante para não justificar uma
// chamada de rede extra (crm.lead.fields/crm.deal.fields) a cada sincronização — mesmo espírito
// do cache de getStatusLabels em client.ts, só que por (webhookUrl, entity) e com expiração, já
// que aqui o custo de servir um valor desatualizado por até 10 min é maior (grava dado errado).
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 50;
// Um mapa por (webhookUrl, entity): com entrada única, tenants/portais alternados expulsavam o
// cache um do outro a cada sincronização (thrash) e forçavam crm.*.fields repetido.
const cache = new Map<string, FieldMapsCacheEntry>();

async function fetchEnumMaps(
  webhookUrl: string,
  entity: BitrixEntityKind,
): Promise<Map<string, EnumTranslation>> {
  const method = entity === 'lead' ? 'crm.lead.fields' : 'crm.deal.fields';
  const codes = BITRIX_FIELD_MAP.map((m) => (entity === 'lead' ? m.leadCode : m.dealCode)).filter(
    (c): c is string => Boolean(c),
  );

  const data = await callBitrix<{ result: Record<string, BitrixFieldDefRaw> }>(
    webhookUrl,
    method,
    {},
  );
  const enumCodes = new Set(
    BITRIX_FIELD_MAP.filter((m) => m.type === 'enumeration' || m.type === 'boolean_sim_nao').map(
      (m) => (entity === 'lead' ? m.leadCode : m.dealCode),
    ),
  );
  const maps = new Map<string, EnumTranslation>();
  for (const code of codes) {
    const def = data.result?.[code];
    if (!def) {
      // Código do mapa ausente neste portal (campo removido/renomeado ou portal de outro
      // tenant): sem warn, o campo simplesmente parava de sincronizar em silêncio.
      logger.warn(
        { code, entity },
        '[bitrix] Campo do BITRIX_FIELD_MAP não existe neste portal — mapeamento desatualizado ou portal divergente',
      );
    } else if (enumCodes.has(code) && def.type && def.type !== 'enumeration') {
      logger.warn(
        { code, entity, portalType: def.type },
        '[bitrix] Tipo do campo no portal difere do BITRIX_FIELD_MAP (enumeration) — tradução de enum indisponível',
      );
    } else if (enumCodes.has(code) && !def.items?.length) {
      logger.warn(
        { code, entity },
        '[bitrix] Campo enumeration do portal sem itens — tradução de enum indisponível',
      );
    }
    const idToText = new Map<string, string>();
    const textToId = new Map<string, string>();
    for (const item of def?.items || []) {
      idToText.set(String(item.ID), item.VALUE);
      textToId.set(normalizeEnumText(item.VALUE), String(item.ID));
    }
    maps.set(code, { idToText, textToId });
  }
  return maps;
}

/**
 * Resolve os mapas ID↔texto de todo campo enumeration/boolean_sim_nao do BITRIX_FIELD_MAP para UM
 * dos dois objetos (Lead ou Negócio) — os IDs de `items` são específicos deste portal, nunca
 * hardcoded (ver cabeçalho de bitrixFieldMap.ts). Esta é a função referenciada lá como
 * "resolveEnumMaps" — antes desta implementação existia só o comentário, sem código nenhum por
 * trás (achado item P4-1 da antiga auditoria BITRIX24-LEAD-FLOW-AUDIT.md — removida do controle de
 * versão em 22/08/2026, ver docs/REMOVED-DOCS.md).
 */
export async function resolveEnumMaps(
  webhookUrl: string,
  entity: BitrixEntityKind,
): Promise<Map<string, EnumTranslation>> {
  const key = `${entity}\0${webhookUrl}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.fetchedAt < CACHE_TTL_MS) {
    return hit.maps;
  }
  const maps = await fetchEnumMaps(webhookUrl, entity);
  cache.set(key, { webhookUrl, entity, maps, fetchedAt: Date.now() });
  while (cache.size > CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  return maps;
}

export interface BitrixFieldOption {
  code: string;
  label: string;
}

interface BitrixFieldMetaRaw {
  title?: string;
  listLabel?: string;
  formLabel?: string;
  filterLabel?: string;
}

/**
 * Lista TODOS os campos existentes (fixos do sistema + UF_CRM_* personalizados) de Lead ou
 * Negócio neste portal — usada pela tela de importação (BitrixImportPanel) para deixar a pessoa
 * escolher, por nome, um campo personalizado para filtrar a busca (ex.: "Segmento", "Perfil de
 * Risco") sem precisar saber o código UF_CRM_ de cor. Mesmo método (`crm.lead.fields`/
 * `crm.deal.fields`) já usado por fetchEnumMaps acima, mas devolvendo o rótulo amigável de cada
 * campo em vez de só os itens de enum dos campos do BITRIX_FIELD_MAP.
 */
export async function getEntityFields(
  webhookUrl: string,
  entity: BitrixEntityKind,
): Promise<BitrixFieldOption[]> {
  const method = entity === 'lead' ? 'crm.lead.fields' : 'crm.deal.fields';
  const data = await callBitrix<{ result: Record<string, BitrixFieldMetaRaw> }>(
    webhookUrl,
    method,
    {},
  );
  return Object.entries(data.result || {})
    .map(([code, meta]) => ({
      code,
      label: meta.title || meta.listLabel || meta.formLabel || meta.filterLabel || code,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
}

/** Chave de comparação de enum: trim, minúsculas e sem acento ("Não" ≡ "nao"). */
export function normalizeEnumText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .trim()
    .toLowerCase();
}

/**
 * Double vindo de qualification (JSON, frequentemente texto pt-BR da UI): aceita número,
 * "1234.56", "1234,56" e "1.234,56". Number("1.234,56") é NaN — antes o campo era
 * descartado em silêncio no outbound.
 */
export function parseBitrixDouble(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/\s+/g, '');
  if (!text) return null;
  const normalized = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function parseBitrixUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:' ? text : null;
  } catch {
    return null;
  }
}

function formatBitrixDate(value: unknown): string | null {
  const date = value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  // Data de negócio em America/Sao_Paulo: toISOString (UTC) deslocava o dia para valores
  // gravados à noite no fuso local (ex.: 2026-09-15T22:00-03:00 virava 2026-09-16).
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

// Contraparte de formatBitrixDate para o sentido de entrada: os alvos `kind: 'lead'` de campos
// `type: 'date'` (resumeDate, contractSignedDate) são colunas Prisma DateTime? — precisam de um
// objeto Date de verdade, não da string "YYYY-MM-DD" truncada que formatBitrixDate produz para o
// payload de saída (Bitrix aceita data pura, mas o engine do Prisma rejeita DateTime sem
// componente de hora com "premature end of input. Expected ISO-8601 DateTime").
function parseInboundBitrixDate(value: unknown): Date | null {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    // Meio-dia UTC: meia-noite UTC exibe o dia anterior em America/Sao_Paulo.
    const date = new Date(`${value.trim()}T12:00:00.000Z`);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

function getByTarget(
  source: {
    lead: Record<string, unknown>;
    qualification: Record<string, unknown>;
    contact: Record<string, unknown>;
  },
  target: BitrixFieldMapping['target'],
): unknown {
  if (target.kind === 'qualification') return source.qualification[target.field];
  if (target.kind === 'contact') return source.contact[target.field];
  return source.lead[target.field];
}

export interface DroppedOutboundField {
  code: string;
  label: string;
  reason: string;
}

export interface OutboundCustomFieldsResult {
  fields: Record<string, unknown>;
  /** Campos com valor local que NÃO foram enviados (enum sem correspondência, double/data/url
   * inválidos). Antes eram descartados em silêncio e o sync era marcado "synced". */
  dropped: DroppedOutboundField[];
}

/**
 * Monta o pedaço `UF_CRM_*` do payload de `crm.lead.add`/`crm.lead.update` (ou Deal) a partir dos
 * ~35 campos comerciais do Atlas — a metade "saída" da ponte que bitrixFieldMap.ts descreve.
 * Campo vazio continua omitido (limpeza não propaga: apagar local não apaga no Bitrix, para não
 * destruir dado que só existe lá). Campo preenchido mas não convertível entra em `dropped`.
 * Enum multi-select: valor local com itens separados por "; " vira array de IDs; item único
 * continua escalar (compatível com campo single e com o inbound, que junta com "; ").
 */
export function buildOutboundCustomFieldsWithReport(
  leadRow: Record<string, unknown>,
  qualification: Record<string, unknown> | null | undefined,
  contactRow: Record<string, unknown> | null | undefined,
  entity: BitrixEntityKind,
  enumMaps: Map<string, EnumTranslation>,
): OutboundCustomFieldsResult {
  const source = { lead: leadRow, qualification: qualification || {}, contact: contactRow || {} };
  const fields: Record<string, unknown> = {};
  const dropped: DroppedOutboundField[] = [];
  const drop = (code: string, label: string, reason: string) => {
    dropped.push({ code, label, reason });
    logger.warn({ code, label, reason }, '[bitrix] Campo local não enviado ao Bitrix');
  };

  for (const mapping of BITRIX_FIELD_MAP) {
    const code = entity === 'lead' ? mapping.leadCode : mapping.dealCode;
    if (!code) continue;

    // Origem: a de marketing preservada no inbound (qualification.origemBitrix) tem
    // precedência sobre Lead.source, que em lead importado é a tag 'Bitrix24 (importado)'
    // (não existe no enum do portal e só gerava drop a cada sync).
    const raw =
      mapping.target.kind === 'lead' && mapping.target.field === 'source'
        ? (source.qualification.origemBitrix ?? getByTarget(source, mapping.target))
        : getByTarget(source, mapping.target);
    if (raw === null || raw === undefined || raw === '') continue;

    if (mapping.type === 'string') {
      const text = Array.isArray(raw)
        ? raw
            .map((v) => String(v).trim())
            .filter(Boolean)
            .join('; ')
        : String(raw).trim();
      if (text) fields[code] = text;
    } else if (mapping.type === 'url') {
      const url = parseBitrixUrl(raw);
      if (url) fields[code] = url;
      else drop(code, mapping.label, 'url inválida');
    } else if (mapping.type === 'double') {
      const n = parseBitrixDouble(raw);
      if (n !== null) fields[code] = n;
      else drop(code, mapping.label, 'número inválido');
    } else if (mapping.type === 'date') {
      const formatted = formatBitrixDate(raw);
      if (formatted) fields[code] = formatted;
      else drop(code, mapping.label, 'data inválida');
    } else if (mapping.type === 'enumeration' || mapping.type === 'boolean_sim_nao') {
      const text =
        mapping.type === 'boolean_sim_nao'
          ? raw === true ||
            raw === 'true' ||
            raw === 1 ||
            raw === '1' ||
            (typeof raw === 'string' && normalizeEnumText(raw) === 'sim')
            ? 'Sim'
            : raw === false ||
                raw === 'false' ||
                raw === 0 ||
                raw === '0' ||
                (typeof raw === 'string' && normalizeEnumText(raw) === 'nao')
              ? 'Não'
              : String(raw)
          : String(raw);
      const parts = text
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean);
      const ids: string[] = [];
      const unknown: string[] = [];
      for (const part of parts) {
        const enumId = enumMaps.get(code)?.textToId.get(normalizeEnumText(part));
        if (enumId) ids.push(enumId);
        else unknown.push(part);
      }
      if (ids.length > 0) fields[code] = ids.length === 1 ? ids[0] : ids;
      if (unknown.length > 0) {
        drop(code, mapping.label, `sem correspondência no enum do portal: ${unknown.join('; ')}`);
      }
    }
  }

  return { fields, dropped };
}

export function buildOutboundCustomFields(
  leadRow: Record<string, unknown>,
  qualification: Record<string, unknown> | null | undefined,
  contactRow: Record<string, unknown> | null | undefined,
  entity: BitrixEntityKind,
  enumMaps: Map<string, EnumTranslation>,
): Record<string, unknown> {
  return buildOutboundCustomFieldsWithReport(leadRow, qualification, contactRow, entity, enumMaps)
    .fields;
}

interface InboundCustomFieldsResult {
  qualification: Record<string, unknown>;
  leadFields: Record<string, unknown>;
  contactRole: string | null;
  /** Todos os alvos kind:'contact' por campo (role, linkedin, ...). Antes só existia
   * contactRole e qualquer campo de contato sobrescreveria o cargo. */
  contactFields: Record<string, string>;
}

// Ao contrário dos outros alvos `kind: 'lead'` deste mapa (todos String?/Boolean? no Prisma), a
// coluna Lead.temperature é o enum LeadTemperature (Frio|Morno|Quente) — só aceita EXATAMENTE um
// desses três valores. Um texto do Bitrix que não bata (ou o ID bruto, quando a tradução do enum
// falha — ver fallback abaixo) faz o Prisma rejeitar o update INTEIRO do Lead, não só este campo.
// É o que gerava "erro interno" no webhook de entrada e na importação (import/webhook chamam
// applyInboundCustomFields e gravam leadFields direto via `...leadFields` sem validação).
const LEAD_ENUM_COLUMNS: Record<string, readonly string[]> = {
  temperature: ['Frio', 'Morno', 'Quente'],
};

/**
 * Garante que um valor destinado a uma coluna `kind: 'lead'` que é enum no Prisma só é gravado
 * quando bate (case-insensitive) com uma das opções válidas — senão devolve `undefined` para o
 * campo ser omitido, em vez de quebrar o update inteiro. Campos `kind: 'lead'` sem enum Prisma
 * (a maioria) passam direto, sem validação.
 */
function coerceLeadFieldValue(field: string, value: unknown): unknown {
  const allowed = LEAD_ENUM_COLUMNS[field];
  if (!allowed) return value;
  return allowed.find((option) => option.toLowerCase() === String(value).trim().toLowerCase());
}

/**
 * Caminho inverso de buildOutboundCustomFields — extrai os `UF_CRM_*` de um registro cru do
 * Bitrix (retorno de crm.lead.get/crm.deal.get, ou de um crm.lead.list cujo `select` os inclui) e
 * devolve os valores já traduzidos (ID de enum → texto) e organizados por destino local, prontos
 * para gravar em Lead/Company/Contact.
 */
export function applyInboundCustomFields(
  raw: Record<string, unknown>,
  entity: BitrixEntityKind,
  enumMaps: Map<string, EnumTranslation>,
): InboundCustomFieldsResult {
  const qualification: Record<string, unknown> = {};
  const leadFields: Record<string, unknown> = {};
  let contactRole: string | null = null;
  const contactFields: Record<string, string> = {};

  for (const mapping of BITRIX_FIELD_MAP) {
    const code = entity === 'lead' ? mapping.leadCode : mapping.dealCode;
    if (!code) continue;

    const rawValue = raw[code];
    if (rawValue === null || rawValue === undefined || rawValue === '') continue;

    let value: unknown;
    if (mapping.type === 'string') {
      value = Array.isArray(rawValue)
        ? rawValue
            .map((v) => String(v).trim())
            .filter(Boolean)
            .join('; ')
        : String(rawValue).trim();
      if (!value) continue;
    } else if (mapping.type === 'url') {
      const url = parseBitrixUrl(Array.isArray(rawValue) ? rawValue[0] : rawValue);
      if (!url) {
        logger.warn(
          { code, label: mapping.label },
          '[bitrix] URL recebida do Bitrix inválida — campo não gravado',
        );
        continue;
      }
      value = url;
    } else if (mapping.type === 'double') {
      const values = (Array.isArray(rawValue) ? rawValue : [rawValue])
        .map((v) => parseBitrixDouble(v))
        .filter((n): n is number => n !== null);
      if (values.length === 0) continue;
      value = values.length === 1 ? values[0] : values.join('; ');
    } else if (mapping.type === 'date') {
      value = parseInboundBitrixDate(rawValue);
      if (!value) continue;
    } else if (mapping.type === 'enumeration' || mapping.type === 'boolean_sim_nao') {
      // Bitrix devolve o ID como string, ou array em campo multi-select (e em alguns
      // single). Preserva TODOS os itens traduzíveis, juntando com "; " — antes só o
      // primeiro era gravado e os demais se perdiam. ID sem tradução é omitido com warn:
      // gravar o ID bruto poluía qualification/Lead e, em boolean, virava `false` falso.
      const ids = (Array.isArray(rawValue) ? rawValue : [rawValue]).map(String);
      const texts: string[] = [];
      for (const id of ids) {
        const text = enumMaps.get(code)?.idToText.get(id);
        if (text) texts.push(text);
        else {
          logger.warn(
            { code, label: mapping.label, idRaw: id },
            '[bitrix] ID de enum recebido do Bitrix sem tradução conhecida — item omitido',
          );
        }
      }
      if (texts.length === 0) continue;
      if (mapping.type === 'boolean_sim_nao') {
        const normalized = normalizeEnumText(texts[0]);
        if (normalized !== 'sim' && normalized !== 'nao') continue;
        value = normalized === 'sim';
      } else {
        value = texts.join('; ');
      }
    } else {
      continue;
    }

    if (mapping.target.kind === 'qualification') {
      qualification[mapping.target.field] = value;
    } else if (mapping.target.kind === 'lead' && mapping.target.field === 'source') {
      // Lead.source é a tag de como o registro entrou no Atlas; a Origem de marketing do
      // Bitrix é preservada em qualification.origemBitrix (antes era descartada nos 3
      // callers) e volta no outbound com precedência sobre a tag.
      qualification.origemBitrix = value;
    } else if (mapping.target.kind === 'contact') {
      contactFields[mapping.target.field] = String(value);
      if (mapping.target.field === 'role') contactRole = String(value);
    } else {
      const coerced = coerceLeadFieldValue(mapping.target.field, value);
      if (coerced === undefined && value !== undefined) {
        logger.warn(
          { code, label: mapping.label, value },
          '[bitrix] Valor recebido não corresponde a nenhuma opção válida da coluna local — campo não gravado (evita rejeitar o update inteiro do Lead)',
        );
        continue;
      }
      leadFields[mapping.target.field] = coerced;
    }
  }

  return { qualification, leadFields, contactRole, contactFields };
}

export interface TranslatedEnumFields {
  fields: Record<string, string>;
  /** Códigos cujo valor não pôde ser gravado como está: campo ausente no portal ou texto
   * sem item correspondente no enum. Quem chama decide (writeback: recusar, fail-closed). */
  untranslated: string[];
}

/**
 * Traduz valores de texto para ID de enum nos campos `UF_CRM_*` de um payload avulso
 * (writeback do Copiloto, cujo mapeamento é por organização e pode apontar campo fora do
 * BITRIX_FIELD_MAP). Campo enumeration espera ID; gravar o texto cru era aceito pela API e
 * simplesmente não gravava nada. Valor que já é ID válido passa intacto; campo não-enum
 * passa intacto.
 */
export type BitrixFieldsEntityKind = BitrixEntityKind | 'company' | 'contact';

export async function translateEnumFieldValues(
  webhookUrl: string,
  entity: BitrixFieldsEntityKind,
  fields: Record<string, string>,
): Promise<TranslatedEnumFields> {
  const method = `crm.${entity}.fields`;
  const data = await callBitrix<{ result: Record<string, BitrixFieldDefRaw> }>(
    webhookUrl,
    method,
    {},
  );
  const defs = data.result;
  if (!defs || typeof defs !== 'object') return { fields, untranslated: [] };

  const translated: Record<string, string> = {};
  const untranslated: string[] = [];
  for (const [code, value] of Object.entries(fields)) {
    const def = defs[code];
    if (!def) {
      untranslated.push(code);
      continue;
    }
    if (def.type !== 'enumeration' || !def.items?.length) {
      translated[code] = value;
      continue;
    }
    if (def.items.some((item) => String(item.ID) === value)) {
      translated[code] = value;
      continue;
    }
    const match = def.items.find(
      (item) => normalizeEnumText(item.VALUE) === normalizeEnumText(value),
    );
    if (match) translated[code] = String(match.ID);
    else untranslated.push(code);
  }
  return { fields: translated, untranslated };
}
