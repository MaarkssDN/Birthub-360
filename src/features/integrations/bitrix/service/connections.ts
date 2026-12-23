import { randomBytes } from 'node:crypto';
import { env } from '../../../../config/env.js';
import { AuditService } from '../../../../lib/audit/audit.service.js';
import { logger } from '../../../../lib/logger.js';
import { prisma } from '../../../../lib/prisma.js';
import { AppError } from '../../../../shared/middlewares/errorHandler.js';
import { assertSafeExternalUrl } from '../../../../shared/security/urlGuard.js';
import { getConnectionWebhookUrl, hostnameOf, normalizeWebhookUrl, testWebhook } from './client.js';

export interface BitrixConnectionSummary {
  id: string;
  label: string;
  portalDomain: string | null;
  /** Endpoint que este portal deve chamar (webhook de saída/"исходящий вебхук" no admin do Bitrix). */
  webhookReceiverUrl: string;
  hasWebhookSecret: boolean;
  inboundEventsEnabled: boolean;
  /** Checkpoint da última importação incremental bem-sucedida (Onda 41, extraction.ts) — ISO
   * string (cruza a API HTTP) ou `null` quando a conexão nunca importou. */
  lastImportedAt: string | null;
}

function buildWebhookReceiverUrl(connectionId: string): string {
  // Mesma variável já usada pelo callback OAuth do Google (ver .env.example) — o servidor não
  // sabe seu próprio domínio público (proxy reverso/Render), então sem isto a URL mostrada na
  // tela seria sempre um caminho relativo/localhost, inútil pra colar num Bitrix real.
  const base = (env.PUBLIC_BASE_URL || '').replace(/\/$/, '');
  return `${base}/api/integrations/bitrix/webhook/${connectionId}`;
}

/** Lista todos os portais Bitrix conectados desta organização. Não existe mais autoconexão por
 * webhook padrão de marca: essa detecção era exclusiva dos dois tenants legados de uma marca
 * anterior, fora de escopo do produto desde 09/2026 (ver CLAUDE.md) — e nunca fazia sentido para
 * uma organização nova. Cada organização conecta seu próprio portal manualmente pela tela de
 * Integrações. */
export async function listBitrixConnections(
  organizationId: string,
): Promise<BitrixConnectionSummary[]> {
  const connections = await prisma.bitrixConnection.findMany({
    where: { organizationId },
    select: {
      id: true,
      label: true,
      webhookUrl: true,
      webhookSecret: true,
      inboundEventsEnabled: true,
      lastImportedAt: true,
    },
    orderBy: { createdAt: 'asc' },
  });

  return connections.map((c) => ({
    id: c.id,
    label: c.label,
    portalDomain: hostnameOf(c.webhookUrl),
    webhookReceiverUrl: buildWebhookReceiverUrl(c.id),
    hasWebhookSecret: Boolean(c.webhookSecret),
    inboundEventsEnabled: c.inboundEventsEnabled,
    lastImportedAt: c.lastImportedAt ? c.lastImportedAt.toISOString() : null,
  }));
}

/** Valida, testa contra o Bitrix24 de verdade e persiste um NOVO portal conectado a esta organização. */
export async function connectBitrix(
  organizationId: string,
  rawWebhookUrl: unknown,
  rawLabel: unknown,
): Promise<{ id: string; portalDomain: string }> {
  if (!rawWebhookUrl || typeof rawWebhookUrl !== 'string') {
    throw new AppError('Informe a URL do webhook de entrada do Bitrix24.', 400);
  }

  const webhookUrl = normalizeWebhookUrl(rawWebhookUrl);
  await assertSafeExternalUrl(webhookUrl);
  const { portalDomain } = await testWebhook(webhookUrl);
  const label = (typeof rawLabel === 'string' && rawLabel.trim()) || portalDomain || 'Bitrix24';

  // Mesmo portal duas vezes na mesma organização gera ambiguidade multi-portal artificial
  // (settings fail-closed) e duas credenciais vivas para revogar. Recusa duplicidade por
  // domínio do portal; trocar o token é desconectar e reconectar (revoga a antiga).
  const existing = await prisma.bitrixConnection.findMany({
    where: { organizationId },
    select: { webhookUrl: true },
  });
  if (portalDomain && existing.some((c) => hostnameOf(c.webhookUrl) === portalDomain)) {
    throw new AppError(
      'Este portal Bitrix24 já está conectado nesta organização. Desconecte a conexão existente antes de reconectar.',
      409,
    );
  }

  const connection = await prisma.bitrixConnection.create({
    data: { organizationId, webhookUrl, label },
  });

  await AuditService.log({
    action: 'INTEGRATION_CONNECTED',
    entity: 'BitrixConnection',
    entityId: connection.id,
    tenantId: organizationId,
    afterState: { portalDomain, label },
  });
  logger.info(
    { organizationId, connectionId: connection.id, portalDomain },
    '[bitrix] Webhook conectado',
  );
  return { id: connection.id, portalDomain };
}

export async function disconnectBitrix(
  organizationId: string,
  connectionId: string,
): Promise<void> {
  const { count } = await prisma.bitrixConnection.deleteMany({
    where: { id: connectionId, organizationId },
  });
  if (count > 0) {
    await AuditService.log({
      action: 'DELETE',
      entity: 'BitrixConnection',
      entityId: connectionId,
      tenantId: organizationId,
    });
  }
}

/**
 * Gera (ou substitui) o segredo do webhook de ENTRADA — comparado contra `auth.application_token`
 * de todo evento recebido em bitrix.webhook.ts antes de aceitar o payload. Devolvido em texto puro
 * SÓ nesta resposta (a pessoa cola no admin do Bitrix agora); leituras seguintes só confirmam que
 * um segredo existe (`hasWebhookSecret`), nunca o valor.
 */
export async function regenerateWebhookSecret(
  organizationId: string,
  connectionId: string,
): Promise<{ webhookSecret: string; webhookReceiverUrl: string }> {
  const connection = await prisma.bitrixConnection.findFirst({
    where: { id: connectionId, organizationId },
  });
  if (!connection)
    throw new AppError('Conexão Bitrix24 não encontrada para esta organização.', 404);

  const webhookSecret = randomBytes(32).toString('hex');
  // Escrita escopada por tenant (id + organizationId), não só a leitura acima: count !== 1
  // é falha fechada. A cifra em repouso segue na extensão do Prisma (encryptedModelFields,
  // que intercepta update/updateMany).
  const updated = await prisma.bitrixConnection.updateMany({
    where: { id: connectionId, organizationId },
    data: { webhookSecret },
  });
  if (updated.count !== 1)
    throw new AppError('Conexão Bitrix24 não encontrada para esta organização.', 404);
  await AuditService.log({
    action: 'UPDATE',
    entity: 'BitrixConnection',
    entityId: connectionId,
    tenantId: organizationId,
    afterState: { webhookSecretRegenerated: true },
  });
  return { webhookSecret, webhookReceiverUrl: buildWebhookReceiverUrl(connectionId) };
}

export async function setInboundEventsEnabled(
  organizationId: string,
  connectionId: string,
  enabled: boolean,
): Promise<void> {
  const connection = await prisma.bitrixConnection.findFirst({
    where: { id: connectionId, organizationId },
  });
  if (!connection)
    throw new AppError('Conexão Bitrix24 não encontrada para esta organização.', 404);
  if (enabled && !connection.webhookSecret) {
    throw new AppError(
      'Gere o segredo do webhook de entrada antes de ativar o recebimento de eventos.',
      400,
    );
  }
  const updated = await prisma.bitrixConnection.updateMany({
    where: { id: connectionId, organizationId },
    data: { inboundEventsEnabled: enabled },
  });
  if (updated.count !== 1)
    throw new AppError('Conexão Bitrix24 não encontrada para esta organização.', 404);
  await AuditService.log({
    action: 'UPDATE',
    entity: 'BitrixConnection',
    entityId: connectionId,
    tenantId: organizationId,
    afterState: { inboundEventsEnabled: enabled },
  });
}

/** Testar saúde de uma conexão existente contra o Bitrix24. */
export async function testBitrixConnection(
  organizationId: string,
  connectionId: string,
): Promise<{ success: boolean; portalDomain: string }> {
  const webhookUrl = await getConnectionWebhookUrl(organizationId, connectionId);
  const { portalDomain } = await testWebhook(webhookUrl);
  return { success: true, portalDomain };
}
