import { prisma } from '../../lib/prisma.js';
import {
  hasAnyIdentifier,
  type NormalizedOptOutSubject,
  normalizeOptOutIdentifier,
  normalizeOptOutOriginChannel,
  normalizeOptOutScope,
  normalizeOptOutSubject,
  type OptOutRecord,
  type OptOutRepository,
  type OptOutScope,
} from '../domain/optOut.js';

/**
 * Adaptador Prisma real de `OptOutRepository` (tabela `OptOutRecord`, ver migration
 * `20260815120000_opt_out_record`). Antes deste arquivo, a única implementação era
 * `InMemoryOptOutRepository` (só para teste) — sem isto, `isOptedOut`/`recordOptOut` não tinham
 * como ser chamados de verdade pelos canais reais (05/06/12), ver
 * `.agents/handoffs/onda-7/17-para-05-06-12-contrato-optout.md`.
 *
 * `scope`/`originChannel` no domínio são lowercase (`'email'|'whatsapp'|'voice'|'global'`); o
 * enum Postgres é PascalCase (`Email|WhatsApp|Voice|Global`) — mapeados aqui, não propagados pro
 * resto do código para não vazar detalhe de schema pra fora da camada de persistência.
 */

const SCOPE_TO_DB: Record<OptOutScope, 'Email' | 'WhatsApp' | 'Voice' | 'Global'> = {
  email: 'Email',
  whatsapp: 'WhatsApp',
  voice: 'Voice',
  global: 'Global',
};

const SCOPE_FROM_DB: Record<'Email' | 'WhatsApp' | 'Voice' | 'Global', OptOutScope> = {
  Email: 'email',
  WhatsApp: 'whatsapp',
  Voice: 'voice',
  Global: 'global',
};

type OptOutRecordRow = {
  id: string;
  organizationId: string;
  scope: 'Email' | 'WhatsApp' | 'Voice' | 'Global';
  leadId: string | null;
  email: string | null;
  phoneE164: string | null;
  originChannel: string;
  reason: string | null;
  evidence: string | null;
  requestedBy: string | null;
  createdAt: Date;
};

function toDomain(row: OptOutRecordRow): OptOutRecord {
  // Linha legada gravada na variante (fullwidth/zero-width) volta na forma
  // limpa: quem compara no domínio nunca casa fantasma contra forma limpa.
  const subject = normalizeOptOutSubject(row);
  return {
    id: row.id,
    organizationId: normalizeOptOutIdentifier(row.organizationId) ?? row.organizationId,
    scope: SCOPE_FROM_DB[row.scope] ?? normalizeOptOutScope(row.scope),
    leadId: subject.leadId,
    email: subject.email,
    phoneE164: subject.phoneE164,
    originChannel: normalizeOptOutOriginChannel(row.originChannel),
    reason: row.reason,
    evidence: row.evidence,
    requestedBy: normalizeOptOutIdentifier(row.requestedBy),
    createdAt: row.createdAt,
  };
}

export class PrismaOptOutRepository implements OptOutRepository {
  async create(record: Omit<OptOutRecord, 'id' | 'createdAt'>): Promise<OptOutRecord> {
    // Fronteira do adaptador também normaliza (FIX-CADENCIAS-38): chamador
    // direto, sem passar pelo serviço central, com artefato de cópia gravava
    // registro incasável — existia, mas nunca bloqueava. Sem tenant ou sem
    // identificador real, erro visível em vez de sucesso inerte.
    const organizationId = normalizeOptOutIdentifier(record.organizationId);
    if (!organizationId) {
      throw new Error('Opt-out sem organizationId aproveitável — nada foi bloqueado.');
    }
    const subject = normalizeOptOutSubject(record);
    if (!hasAnyIdentifier(subject)) {
      throw new Error('Opt-out sem identificador aproveitável — nada foi bloqueado.');
    }
    const row = await prisma.optOutRecord.create({
      data: {
        organizationId,
        scope: SCOPE_TO_DB[normalizeOptOutScope(record.scope)],
        leadId: subject.leadId,
        email: subject.email,
        phoneE164: subject.phoneE164,
        originChannel: normalizeOptOutOriginChannel(record.originChannel),
        reason: record.reason,
        evidence: record.evidence,
        requestedBy: normalizeOptOutIdentifier(record.requestedBy),
      },
    });
    return toDomain(row);
  }

  async findMatches(
    organizationId: string,
    subject: NormalizedOptOutSubject,
  ): Promise<OptOutRecord[]> {
    const normalizedOrganizationId = normalizeOptOutIdentifier(organizationId);
    const normalized = normalizeOptOutSubject(subject);
    const or: Array<Record<string, unknown>> = [];
    if (normalized.leadId) or.push({ leadId: normalized.leadId });
    if (normalized.email) or.push({ email: normalized.email });
    if (normalized.phoneE164) or.push({ phoneE164: normalized.phoneE164 });
    if (!normalizedOrganizationId || or.length === 0) return [];

    const rows = await prisma.optOutRecord.findMany({
      where: { organizationId: normalizedOrganizationId, OR: or },
    });
    return rows.map(toDomain);
  }

  /**
   * `limit` omitido → lista COMPLETA do tenant (sem truncamento silencioso): consumidores
   * em lote e telas de auditoria precisam enxergar todo opt-out registrado, inclusive os
   * mais antigos — truncar aqui reabriria o fail-open que a trava de opt-out existe para
   * fechar (TAREFA do plano de saneamento W3, handoff 17→01A). `limit` explícito → no
   * máximo N registros (clamp 1..500), para chamadas que realmente querem uma página.
   */
  async list(organizationId: string, limit?: number): Promise<OptOutRecord[]> {
    const normalizedOrganizationId = normalizeOptOutIdentifier(organizationId);
    if (!normalizedOrganizationId) return [];
    const rows = await prisma.optOutRecord.findMany({
      where: { organizationId: normalizedOrganizationId },
      orderBy: { createdAt: 'desc' },
      ...(limit === undefined ? {} : { take: Math.min(Math.max(limit, 1), 500) }),
    });
    return rows.map(toDomain);
  }
}

/** Instância única, sem estado próprio além da conexão Prisma já compartilhada pelo app. */
export const prismaOptOutRepository = new PrismaOptOutRepository();
