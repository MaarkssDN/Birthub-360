import express, { type Request, type Response, Router } from 'express';
import { env } from '../../../config/env.js';
import { logger } from '../../../lib/logger.js';
import { readRawWebhookBody } from '../../../shared/http/rawWebhookBody.js';
import {
  claimWebhookDelivery,
  webhookDeliveryFingerprint,
} from '../../../shared/security/webhookReplayGuard.js';
import { webhookPostOnly } from '../shared/webhookMethodGuard.js';
import {
  type ChatwootWebhookEvent,
  classifyChatwootEvent,
  createChatwootMemoryReplayGuard,
  isKnownChatwootEvent,
  isValidChatwootSignature,
  validateChatwootEventShape,
} from './chatwoot.helpers.js';

/**
 * Dedupe degradado por processo, usado só quando o replay guard do Redis
 * está indisponível (`unavailable`): sem ele, a reentrega passava em
 * silêncio com o mesmo outcome de sucesso de uma entrega protegida.
 * Limites (restart/multi-instância) documentados em chatwoot.helpers.ts.
 */
const memoryReplayGuard = createChatwootMemoryReplayGuard();

/**
 * Webhook de ENTRADA do Chatwoot (OS-6, docker-compose.services.yml) — hoje só valida a
 * assinatura e registra o evento em log; não escreve nada no CRM. Decidir COMO uma conversa do
 * Chatwoot deveria virar lead/contato/atividade é uma decisão de produto (criar automaticamente?
 * só quando o inbox é X? qual contato bate com qual lead?) que ainda não foi tomada — ver plano
 * de rollout dos 50 open-sources. Isto só prova que a entrega é autêntica e chega até aqui.
 */
async function handleWebhook(req: Request, res: Response): Promise<void> {
  const secret = env.CHATWOOT_WEBHOOK_SECRET;
  if (!secret) {
    // Fail-closed: mesmo padrão de todo webhook de entrada deste projeto (ver birthVoice.webhook.ts)
    // — sem segredo não há como distinguir o Chatwoot de qualquer um que descubra esta URL.
    logger.error('Webhook do Chatwoot recebido, mas CHATWOOT_WEBHOOK_SECRET não está configurado.');
    // 401 (não 5xx): sem segredo a entrega é, por definição, não autenticável; o erro de
    // configuração fica visível no log acima, sem expor stack nem estado do servidor ao chamador.
    res.status(401).json({ success: false, error: 'Assinatura inválida.' });
    return;
  }

  const rawBody = readRawWebhookBody(req);
  if (!rawBody) {
    logger.error(
      'Webhook do Chatwoot sem corpo bruto — a rota precisa ser montada antes do express.json().',
    );
    res.status(500).json({ success: false, error: 'Configuração de rota inválida.' });
    return;
  }

  const signatureHeader = req.header('x-chatwoot-signature');
  const timestampHeader = req.header('x-chatwoot-timestamp');
  if (!isValidChatwootSignature({ rawBody, signatureHeader, timestampHeader, secret })) {
    logger.warn(
      'Webhook do Chatwoot com assinatura inválida ou timestamp fora da janela — descartado.',
    );
    res.status(401).json({ success: false, error: 'Assinatura inválida.' });
    return;
  }

  // Parse ANTES do claim de idempotência: reivindicar a entrega e só depois
  // descobrir que o corpo não é JSON válido faria o retry legítimo cair em
  // 'duplicate-delivery' (200) sem o evento jamais ter sido processado —
  // falso sucesso com perda do evento.
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody.toString('utf8'));
  } catch {
    res.status(400).json({ success: false, error: 'Corpo não é JSON válido.' });
    return;
  }

  // Forma inválida (sem event/account.id, ids malformados) é 400 sem claim:
  // aceitar como 'logged' seria falso sucesso e o evento se perderia sem
  // tenant identificável.
  const shape = validateChatwootEventShape(parsed);
  if (!shape.valid) {
    logger.warn(
      { reason: shape.reason },
      'Webhook do Chatwoot com payload malformado — descartado.',
    );
    res.status(400).json({ success: false, error: 'Payload de evento inválido.' });
    return;
  }
  const event: ChatwootWebhookEvent = shape.event;

  // Fingerprint pela identidade do evento quando ela existe: retry do provedor
  // pode vir reassinado (novo timestamp/assinatura) e a assinatura sozinha não
  // deduparia. Sem id de mensagem, cai para a assinatura (função de corpo +
  // timestamp — reenvio idêntico produz o mesmo fingerprint). account.id entra
  // no fingerprint para o mesmo id de conversa/mensagem em contas (tenants)
  // distintas do Chatwoot não colidirem.
  const fingerprint =
    event.message?.id != null
      ? webhookDeliveryFingerprint(
          'chatwoot-event',
          String(event.account?.id ?? ''),
          event.event ?? '',
          String(event.conversation?.id ?? ''),
          String(event.message.id),
        )
      : webhookDeliveryFingerprint(signatureHeader);
  const replayCheck = await claimWebhookDelivery('chatwoot', fingerprint);
  if (replayCheck === 'replay') {
    res.status(200).json({ success: true, outcome: 'duplicate-delivery' });
    return;
  }

  // Redis indisponível/não configurado: o guard genérico é fail-open por
  // decisão documentada (não perder entrega legítima), mas tratar
  // 'unavailable' igual a 'fresh' deixava o replay passar em silêncio.
  // Fallback em memória barra a reentrega neste processo e o modo
  // degradado vai declarado no log e na resposta — sucesso sem claim
  // comprovado não é mais indistinguível de sucesso protegido.
  const dedupe = replayCheck === 'unavailable' ? 'memory-fallback' : 'redis';
  if (dedupe === 'memory-fallback') {
    if (memoryReplayGuard.claim(fingerprint) === 'replay') {
      logger.warn(
        { event: event.event ?? null, accountId: event.account?.id ?? null, dedupe },
        'Webhook do Chatwoot duplicado (dedupe em memória, Redis indisponível) — descartado.',
      );
      res.status(200).json({ success: true, outcome: 'duplicate-delivery', dedupe });
      return;
    }
    logger.warn(
      { event: event.event ?? null, accountId: event.account?.id ?? null, dedupe },
      'Webhook do Chatwoot sem replay guard do Redis — dedupe degradado em memória.',
    );
  }
  const dedupeField = dedupe === 'memory-fallback' ? { dedupe } : {};

  // Evento desconhecido (typo de integração, evento novo do provedor) não é
  // 'logged' como se tivesse sido tratado: outcome honesto de ignorado,
  // visível para quem monitora, sem quebrar com 4xx (retry não resolveria).
  if (!isKnownChatwootEvent(event.event)) {
    logger.warn(
      { event: event.event ?? null, accountId: event.account?.id ?? null },
      'Webhook do Chatwoot com evento desconhecido — ignorado.',
    );
    res.status(200).json({ success: true, outcome: 'ignored-unknown-event', ...dedupeField });
    return;
  }

  // Classificação da direção já existia em classifyChatwootEvent mas o
  // webhook não a usava: resposta do atendente, nota privada e atividade
  // caíam no mesmo 'logged' da mensagem do cliente, indistinguíveis para
  // quem monitora a fila/SLA. A ação vai no log e na resposta (outcome
  // 'logged' preservado por compatibilidade).
  const action = classifyChatwootEvent(event);
  logger.info(
    {
      event: event.event ?? null,
      action,
      conversationId: event.conversation?.id ?? null,
      inboxId: event.conversation?.inbox_id ?? null,
      accountId: event.account?.id ?? null,
      dedupe,
    },
    'Webhook do Chatwoot recebido e autenticado (sem sincronização com o CRM ainda).',
  );

  res.status(200).json({ success: true, outcome: 'logged', action, ...dedupeField });
}

const router = Router();

// express.raw porque a assinatura HMAC é calculada sobre os bytes exatos do corpo (junto com o
// timestamp). Esta rota é montada antes do express.json() global em src/bootstrap/webhooks.ts.
router.post('/webhook', express.raw({ type: '*/*', limit: '1mb' }), handleWebhook);
router.all('/webhook', webhookPostOnly);

export const chatwootWebhookRoutes = router;
