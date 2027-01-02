// Contrato que todo adapter de CRM implementa. O resto da aplicação (CRM
// interno, Mesa de Tratamento, automações, inteligência comercial) deveria
// depender só desta interface — nunca de um tipo/serviço específico de um
// provedor. Um novo provedor (Pipedrive, HubSpot, RD Station, Salesforce...)
// é uma nova classe implementando `CrmAdapter`, sem tocar em código que já
// depende da interface.

import type {
  CrmAuthConfig,
  CrmConnectionConfig,
  CrmEntityKind,
  CrmFieldMapping,
  CrmPipelineStage,
  CrmProviderId,
  CrmRecord,
  CrmWebhookEvent,
} from './types.js';

export interface CrmListFilters {
  search?: string;
  stageId?: string;
  assignedToExternalId?: string;
  /** Filtro por um campo customizado já traduzido para nome semântico (ver `CrmFieldMapping`). */
  customField?: { semanticField: string; value: string };
}

export interface CrmPagination {
  /** Cursor opaco devolvido por uma página anterior — cada provedor pagina do seu jeito
   * (offset numérico, cursor de token, ...); a aplicação nunca deveria interpretar este valor. */
  cursor?: string;
  limit: number;
}

export interface CrmListResult {
  records: CrmRecord[];
  nextCursor: string | null;
  total?: number;
}

export interface CrmConnectionTestResult {
  ok: boolean;
  /** Domínio/identificador do portal, quando aplicável (ex.: subdomínio do Bitrix24). */
  portalLabel?: string;
  message?: string;
}

/**
 * Todo método recebe a `CrmConnectionConfig` inteira (não só `CrmAuthConfig`) — o adapter
 * precisa do `id` da conexão para associar registros (`CrmRecord.connectionId`) e, quando o
 * provedor verifica assinatura de webhook, do `webhookSecret` — nenhum dos dois é parte da
 * credencial usada para CHAMAR a API (`auth`), então não cabiam ali.
 */
export interface CrmAdapter {
  readonly provider: CrmProviderId;

  /** Quais `CrmEntityKind` este provedor realmente distingue — o Bitrix trata "lead" e "deal"
   * como objetos totalmente diferentes (Lead é lista plana de status, sem pipeline; Deal tem
   * pipeline/etapa reais); a maioria dos SaaS modernos (HubSpot, Pipedrive) só tem "deal". Uma UI
   * genérica usa isto para decidir se oferece a escolha de objeto ou não. */
  readonly supportedKinds: readonly CrmEntityKind[];

  /** Valida que a configuração de auth realmente fala com o CRM, antes de persistir a conexão. */
  testConnection(auth: CrmAuthConfig): Promise<CrmConnectionTestResult>;

  /** Lista registros para revisão/importação — nunca grava nada no CRM interno sozinho
   * (mesmo princípio que a importação manual do Bitrix já seguia: só lista, quem decide o que
   * vira lead local é uma camada acima). */
  listRecords(connection: CrmConnectionConfig, kind: CrmEntityKind, filters: CrmListFilters, pagination: CrmPagination): Promise<CrmListResult>;

  getRecord(connection: CrmConnectionConfig, kind: CrmEntityKind, externalId: string): Promise<CrmRecord | null>;

  /** Cria ou atualiza um registro no CRM externo (Cliente/Hub → CRM) — usado pelo push automático
   * de leads novos, equivalente ao antigo `pushLeadToBitrix`. */
  upsertRecord(connection: CrmConnectionConfig, kind: CrmEntityKind, record: Partial<CrmRecord> & { externalId?: string }): Promise<CrmRecord>;

  updateStage(connection: CrmConnectionConfig, kind: CrmEntityKind, externalId: string, stageId: string): Promise<void>;

  /** Devolve `[]` para um `kind` sem pipeline/etapa real (ex.: Lead no Bitrix) — nunca lança
   * só porque o objeto não tem esse conceito. */
  listPipelineStages(connection: CrmConnectionConfig, kind: CrmEntityKind): Promise<CrmPipelineStage[]>;

  /**
   * Traduz e valida um payload de webhook recebido cru — verifica a assinatura/segredo do
   * provedor internamente (`connection.webhookSecret`, equivalente ao `auth.application_token`
   * checado em bitrix.webhook.ts) e devolve `null` quando o payload não corresponde a um evento
   * reconhecido ou a assinatura não bate (nunca lança por um payload desconhecido).
   */
  parseWebhookEvent(connection: CrmConnectionConfig, rawBody: unknown, headers: Record<string, string>): Promise<CrmWebhookEvent | null>;

  /** Mapeamento de campos customizados desta conexão — pode vir de configuração persistida
   * (equivalente ao antigo `BITRIX_FIELD_MAP`) em vez de hardcoded no adapter. */
  getFieldMappings(connection: CrmConnectionConfig, kind: CrmEntityKind): Promise<CrmFieldMapping[]>;
}
