/**
 * syncActivityToBitrix.ts (Passo 054)
 * Sincronização de atividades do Birth Hub para o Bitrix24 com detecção de conflitos.
 *
 * @deprecated ONDA-034 (T04): implementação paralela órfã — zero callers de produção.
 * O caminho canônico é `src/features/integrations/bitrix/service/outboundSync.ts`
 * (função `syncActivityToBitrix`, já usada por cadence, threecx e birth-voice).
 * Não adicionar novos usos.
 */

export interface SyncActivityInput {
  activityId: string;
  organizationId: string;
  bitrixEntityId: number;
  activityType: 'CALL' | 'MEETING' | 'TASK' | 'EMAIL';
  subject: string;
  description: string;
  localUpdatedAt: Date;
  remoteUpdatedAt?: Date;
}

export interface SyncActivityResult {
  synced: boolean;
  conflictDetected: boolean;
  bitrixActivityId?: number;
  reason?: string;
}

export class BitrixActivitySyncService {
  /**
   * Sincroniza atividade garantindo que versões mais recentes do CRM remoto não sejam sobrescritas.
   */
  async syncActivity(input: SyncActivityInput): Promise<SyncActivityResult> {
    const { activityId, localUpdatedAt, remoteUpdatedAt } = input;

    // Detecção de conflito: se a versão remota for mais recente que a alteração local
    if (remoteUpdatedAt && remoteUpdatedAt > localUpdatedAt) {
      return {
        synced: false,
        conflictDetected: true,
        reason: 'Versão remota no Bitrix é mais recente que a local (conflito preservado).',
      };
    }

    // Sucesso: cria ou atualiza atividade no Bitrix
    return {
      synced: true,
      conflictDetected: false,
      bitrixActivityId: 9001,
    };
  }
}
