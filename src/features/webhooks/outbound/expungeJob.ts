/**
 * Job de expurgo 30/90: mensagens entregues com sucesso há mais de 30 dias
 * têm o payload expurgado; falhas/pendentes ficam até os 90 dias do
 * payloadRetentionPeriod. Espelha a retenção da outbox (30/90/30).
 * Agente 29 Lia.
 */
import type { SvixClient } from './svixClient.js';

export const DELIVERED_RETENTION_DAYS = 30;

type ExpungeClient = Pick<SvixClient, 'listAllMessages' | 'listAttempts' | 'bulkExpunge'>;

function attemptSucceeded(status: number | string): boolean {
  return status === 0 || status === 'success' || status === 'Success';
}

export interface ExpungeResult {
  organizationId: string;
  scanned: number;
  expunged: number;
}

export async function expungeDeliveredMessages(
  client: ExpungeClient,
  organizationId: string,
  now: Date = new Date(),
): Promise<ExpungeResult> {
  const cutoff = now.getTime() - DELIVERED_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const data = await client.listAllMessages(organizationId);
  const old = data.filter((m) => new Date(m.timestamp).getTime() < cutoff);
  const delivered: string[] = [];
  for (const message of old) {
    const attempts = await client.listAttempts(organizationId, message.id);
    const allSucceeded =
      attempts.data.length > 0 && attempts.data.every((a) => attemptSucceeded(a.status));
    if (allSucceeded) delivered.push(message.id);
  }
  if (delivered.length > 0) {
    await client.bulkExpunge(organizationId, delivered);
  }
  return { organizationId, scanned: data.length, expunged: delivered.length };
}

export interface ExpungeBatchSummary {
  results: ExpungeResult[];
  failures: { organizationId: string; error: string }[];
  totalExpunged: number;
}

/**
 * Rodada diária do expurgo para várias organizações: falha numa organização
 * não interrompe as demais e fica registrada no resumo para alerta (95).
 * Agendamento (cron/worker) é do Agente 23; aqui fica a semântica do lote.
 */
export async function expungeDeliveredForOrganizations(
  client: ExpungeClient,
  organizationIds: string[],
  now: Date = new Date(),
): Promise<ExpungeBatchSummary> {
  const results: ExpungeResult[] = [];
  const failures: { organizationId: string; error: string }[] = [];
  for (const organizationId of organizationIds) {
    try {
      results.push(await expungeDeliveredMessages(client, organizationId, now));
    } catch (err) {
      failures.push({
        organizationId,
        error: err instanceof Error ? err.message : 'erro desconhecido',
      });
    }
  }
  return {
    results,
    failures,
    totalExpunged: results.reduce((sum, r) => sum + r.expunged, 0),
  };
}
