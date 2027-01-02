// Tabela canônica de rotas de sincronização Bitrix24 — caminho ÚNICO.
//
// Diagnóstico (base feat/crm-connector-integracao @ ccf598a): hoje o mesmo
// provedor é alcançado por caminhos paralelos que não se conhecem:
//   1. nativo: service/syncRules.ts (pull por regra/tick), service/
//      outboundSync.ts (push), service/extraction.ts (carga), bitrix.webhook.ts
//      (entrada), jobs/bitrixDriftScan.worker.ts, filas em src/lib/queue/*;
//   2. conector: adapters/bitrix.adapter.ts chamado direto por
//      BitrixCrmProvider.ts e shared/crmConnectorBridge.ts (leitura/push sem
//      tick, sem lock, sem log de sync — e getRecord engole erro virando null);
//   3. órfãos @deprecated sem callers: syncActivityToBitrix.ts e
//      paginatedExtractor.ts (raiz de features/integrations/bitrix) e
//      src/lib/integrations/bitrix/** (batch/mapping/client, zero imports).
//
// Esta tabela é a fonte única de verdade de "qual intenção de sync vai para
// onde". Quem chama declara a INTENÇÃO; só o roteador (unifiedSync.ts) conhece
// a porta de execução. Caminho fora da tabela não é caminho novo: é desvio a
// migrar (ver README.md desta pasta e handoffs).
//
// NÃO duplica C62/C63 (PR #1515, em G4): completude de extração, saúde do
// tick e alertas continuam lá (syncCompleteness.ts + métricas/alertas). Aqui
// só se consome o veredito: resultado parcial NUNCA vira sucesso.

export type BitrixSyncRouteId =
  | 'pull.incremental' // Bitrix -> local, por regra, no tick
  | 'pull.extraction' // Bitrix -> local, carga/extraction guiada
  | 'push.record' // local -> Bitrix, criar/atualizar registro
  | 'push.stage' // local -> Bitrix, mudar etapa/status
  | 'push.activity' // local -> Bitrix, atividade/comentário
  | 'webhook.inbound' // Bitrix -> local, evento recebido
  | 'drift.scan' // reconciliação/detecção de divergência
  | 'read.list' // leitura para revisão/importação (não grava local)
  | 'read.get'; // leitura pontual

export interface BitrixSyncRoute {
  id: BitrixSyncRouteId;
  direction: 'in' | 'out' | 'read';
  /** true = altera estado (local ou remoto): exige chave de idempotência. */
  mutating: boolean;
  /** Implementação canônica atual que a porta deve delegar (dono entre parênteses). */
  canonicalOwner: string;
  /** Caminhos paralelos que devem migrar para esta rota — não criar novos usos. */
  legacyAliases: readonly string[];
}

export const BITRIX_SYNC_ROUTES: readonly BitrixSyncRoute[] = [
  {
    id: 'pull.incremental',
    direction: 'in',
    mutating: true,
    canonicalOwner: 'src/features/integrations/bitrix/service/syncRules.ts#runBitrixSyncTick (53 Vega)',
    legacyAliases: ['src/lib/queue/bitrixSync.worker.ts chamando o tick direto (vira só o relógio da rota)'],
  },
  {
    id: 'pull.extraction',
    direction: 'in',
    mutating: true,
    canonicalOwner: 'src/features/integrations/bitrix/service/extraction.ts (52 Lino)',
    legacyAliases: [
      'src/features/integrations/bitrix/paginatedExtractor.ts (@deprecated, órfão)',
      'src/lib/integrations/bitrix/batch/extractor.ts (órfão, zero imports)',
    ],
  },
  {
    id: 'push.record',
    direction: 'out',
    mutating: true,
    canonicalOwner: 'src/features/integrations/bitrix/service/outboundSync.ts#pushLeadToBitrix (53 Vega)',
    legacyAliases: [
      'packages/crm-connector/src/adapters/bitrix.adapter.ts#upsertRecord chamado direto',
      'src/lib/queue/bitrixOutbound.queue.ts chamando o push direto (vira só a fila da rota)',
      'src/features/integrations/bitrix/infra/BitrixLeadWritebackAdapter.ts (avaliar na migração)',
    ],
  },
  {
    id: 'push.stage',
    direction: 'out',
    mutating: true,
    canonicalOwner: 'packages/crm-connector/src/adapters/bitrix.adapter.ts#updateStage (50 Atlas)',
    legacyAliases: ['update de STAGE_ID/STATUS_ID solto em service/* (migrar para a rota)'],
  },
  {
    id: 'push.activity',
    direction: 'out',
    mutating: true,
    canonicalOwner: 'src/features/integrations/bitrix/service/outboundSync.ts#syncActivityToBitrix (53 Vega)',
    legacyAliases: ['src/features/integrations/bitrix/syncActivityToBitrix.ts (@deprecated, órfão)'],
  },
  {
    id: 'webhook.inbound',
    direction: 'in',
    mutating: true,
    canonicalOwner: 'src/features/integrations/bitrix/bitrix.webhook.ts (53 Vega)',
    legacyAliases: ['packages/crm-connector/src/adapters/bitrix.adapter.ts#parseWebhookEvent solto (só traduz; quem processa é a rota)'],
  },
  {
    id: 'drift.scan',
    direction: 'read',
    mutating: false,
    canonicalOwner: 'src/features/integrations/bitrix/service/driftScan.ts (59 Ruy)',
    legacyAliases: [],
  },
  {
    id: 'read.list',
    direction: 'read',
    mutating: false,
    canonicalOwner: 'packages/crm-connector/src/adapters/bitrix.adapter.ts#listRecords (50 Atlas)',
    legacyAliases: [
      'src/features/integrations/bitrix/BitrixCrmProvider.ts#listLeads chamando o adapter direto',
      'src/features/integrations/shared/crmConnectorBridge.ts chamando o adapter direto',
      'src/lib/integrations/bitrix/client.ts (órfão, zero imports)',
    ],
  },
  {
    id: 'read.get',
    direction: 'read',
    mutating: false,
    canonicalOwner: 'packages/crm-connector/src/adapters/bitrix.adapter.ts#getRecord (50 Atlas)',
    legacyAliases: ['getRecord devolvendo null em erro (falha silenciosa — ver README; correção é do dono do adapter)'],
  },
] as const;

const ROUTE_BY_ID = new Map<BitrixSyncRouteId, BitrixSyncRoute>(BITRIX_SYNC_ROUTES.map((r) => [r.id, r]));

export function getBitrixSyncRoute(id: BitrixSyncRouteId): BitrixSyncRoute {
  const route = ROUTE_BY_ID.get(id);
  if (!route) throw new Error(`Rota de sync Bitrix desconhecida: ${String(id)}`);
  return route;
}

export function isBitrixSyncRouteId(value: string): value is BitrixSyncRouteId {
  return ROUTE_BY_ID.has(value as BitrixSyncRouteId);
}
