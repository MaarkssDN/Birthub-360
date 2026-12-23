/**
 * PrismaCallRecordRepository.ts (Passo 039)
 *
 * Verdade de estado (FIX-SENTIMENTO-20261215, achado AUDIT-SENTIMENTO
 * HYPERION/MSG-20261215-0243): NÃO existe persistência durável de
 * CallRecord neste módulo — não há model Prisma correspondente e nenhum
 * caller de produção. A única implementação real é efêmera em memória
 * (testes/dev). `PrismaCallRecordRepository` é fail-closed: qualquer uso
 * lança erro explícito em vez de fingir durabilidade gravando em memória.
 * Persistência real exige model + migration + retenção/expurgo LGPD e
 * decisão de produto sobre o caller (pipeline hoje desconectado).
 */

import { randomUUID } from 'node:crypto';

export interface DiarizedTurn {
  speaker: 'SELLER' | 'CUSTOMER';
  text: string;
  startMs?: number;
  endMs?: number;
}

export interface CallRecordData {
  id: string;
  organizationId: string;
  callId: string;
  sellerId: string;
  customerRef: string;
  durationMs: number;
  aiLatencyMs: number;
  redactedTranscript: string;
  talkRatioSeller: number;
  talkRatioCustomer: number;
  sentiment?: 'POSITIVO' | 'NEUTRO' | 'NEGATIVO';
  sentimentScore?: number;
  diarizedTurns?: DiarizedTurn[];
  createdAt: Date;
}

export interface CallRecordRepository {
  /** Natureza real do armazenamento — nunca declarar durável sem ser. */
  readonly persistence: 'in-memory-ephemeral' | 'durable' | 'not-implemented';
  saveCallRecord(record: Omit<CallRecordData, 'id' | 'createdAt'>): Promise<CallRecordData>;
  findByCallId(organizationId: string, callId: string): Promise<CallRecordData | null>;
  listByOrganization(organizationId: string): Promise<CallRecordData[]>;
}

export interface InMemoryCallRecordRepositoryOptions {
  /** Teto de registros retidos; os mais antigos são descartados (FIFO). */
  maxRecords?: number;
  /** Tempo de vida de cada registro em ms; expirados somem na leitura. */
  ttlMs?: number;
}

const DEFAULT_MAX_RECORDS = 1000;
const DEFAULT_TTL_MS = 60 * 60 * 1000; // 1h — efêmero por desenho, não é retenção LGPD

/**
 * Implementação efêmera para testes/dev. Perde tudo no restart, não é
 * compartilhada entre instâncias e tem teto + TTL para não acumular
 * transcrições (mesmo redigidas) sem limite.
 */
export class InMemoryCallRecordRepository implements CallRecordRepository {
  readonly persistence = 'in-memory-ephemeral' as const;
  private records = new Map<string, CallRecordData>();
  private readonly maxRecords: number;
  private readonly ttlMs: number;

  constructor(options: InMemoryCallRecordRepositoryOptions = {}) {
    this.maxRecords = Math.max(1, options.maxRecords ?? DEFAULT_MAX_RECORDS);
    this.ttlMs = Math.max(0, options.ttlMs ?? DEFAULT_TTL_MS);
  }

  private pruneExpired(now: number): void {
    for (const [key, record] of this.records) {
      if (now - record.createdAt.getTime() >= this.ttlMs) this.records.delete(key);
    }
  }

  async saveCallRecord(record: Omit<CallRecordData, 'id' | 'createdAt'>): Promise<CallRecordData> {
    const now = Date.now();
    this.pruneExpired(now);
    const key = `${record.organizationId}:${record.callId}`;
    this.records.delete(key); // regravação renova a posição FIFO
    const data: CallRecordData = {
      ...record,
      id: `cdr-${randomUUID()}`,
      createdAt: new Date(now),
    };
    this.records.set(key, data);
    while (this.records.size > this.maxRecords) {
      const oldest = this.records.keys().next().value;
      if (oldest === undefined) break;
      this.records.delete(oldest);
    }
    return data;
  }

  async findByCallId(organizationId: string, callId: string): Promise<CallRecordData | null> {
    this.pruneExpired(Date.now());
    return this.records.get(`${organizationId}:${callId}`) ?? null;
  }

  async listByOrganization(organizationId: string): Promise<CallRecordData[]> {
    this.pruneExpired(Date.now());
    const out: CallRecordData[] = [];
    for (const r of this.records.values()) {
      if (r.organizationId === organizationId) out.push(r);
    }
    return out;
  }
}

const NOT_IMPLEMENTED =
  'PrismaCallRecordRepository não implementado: não há persistência durável de CallRecord ' +
  '(sem model Prisma/retenção definidos). Use InMemoryCallRecordRepository apenas para ' +
  'testes/dev efêmeros, ou implemente a persistência real antes de ligar o pipeline.';

/**
 * Fail-closed: antes esta classe herdava o repositório em memória e
 * fingia persistência durável. Agora qualquer operação lança erro
 * explícito — verdade de estado sem mascaramento.
 */
export class PrismaCallRecordRepository implements CallRecordRepository {
  readonly persistence = 'not-implemented' as const;

  async saveCallRecord(): Promise<CallRecordData> {
    throw new Error(NOT_IMPLEMENTED);
  }

  async findByCallId(): Promise<CallRecordData | null> {
    throw new Error(NOT_IMPLEMENTED);
  }

  async listByOrganization(): Promise<CallRecordData[]> {
    throw new Error(NOT_IMPLEMENTED);
  }
}
