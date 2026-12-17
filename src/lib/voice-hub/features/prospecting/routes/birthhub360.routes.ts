import express from 'express';
import { logger } from '../../../lib/logger.js';
import {
  voiceProspectingService,
  BlandConfigurationError,
  ExternalAiConsentRequiredError,
} from '../services/voice.service.js';
import {
  birthhub360OutboundPayloadSchema,
  blandCallResultSchema,
} from '../validators/birthhub360.schema.js';
import { safeEqual } from '../lib/safeCompare.js';
import {
  beginBlandCallbackProcessing,
  completeBlandCallbackProcessing,
  IdempotencyCheckFailedError,
  releaseBlandCallbackProcessing,
} from '../lib/webhookIdempotency.js';
import { upsertBirthub360CallResult } from '../../../repositories/birthhub360CallResultRepository.js';

const router = express.Router();

// This router is mounted before the global express.json() (see server.ts — it also needs to run
// before csrfProtection, since both routes below are server-to-server webhooks authenticated by
// their own secret, not by session cookie/Origin). It therefore owns its JSON body parser.
router.use(express.json());

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Authenticates the Birth Hub 360 CRM as the caller via a pre-shared secret sent in a custom header.
 * Fails closed: if the secret isn't configured server-side, every request is rejected rather than
 * silently accepted.
 */
function validateBirthhub360Secret(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
) {
  const expectedSecret = process.env.BIRTHHUB360_WEBHOOK_SECRET;
  if (!expectedSecret) {
    logger.error(
      'Birth Hub 360 webhook rejected: BIRTHHUB360_WEBHOOK_SECRET is not configured (failing closed)',
    );
    return res.status(503).json({ error: 'Integração Birth Hub 360 não está configurada.' });
  }

  const provided = req.headers['x-birthhub360-webhook-secret'];
  if (typeof provided !== 'string' || !safeEqual(provided, expectedSecret)) {
    logger.warn('Birth Hub 360 webhook rejected: missing or invalid shared secret', {
      hasHeader: typeof provided === 'string',
    });
    return res.status(401).json({ error: 'Não autorizado.' });
  }

  return next();
}

/**
 * Authenticates the Bland AI call-result callback via a token embedded in the callback URL itself
 * (Bland AI's outbound-call API takes a plain `webhook` URL with no custom-header support, so a
 * shared secret has to travel in the path).
 */
function validateBlandCallbackToken(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
) {
  const expectedToken = process.env.BLAND_WEBHOOK_TOKEN;
  if (!expectedToken) {
    logger.error(
      'Bland AI callback rejected: BLAND_WEBHOOK_TOKEN is not configured (failing closed)',
    );
    return res.status(503).json({ error: 'Callback da Bland AI não está configurado.' });
  }

  const provided = req.params.token;
  if (typeof provided !== 'string' || !safeEqual(provided, expectedToken)) {
    logger.warn('Bland AI callback rejected: invalid token');
    return res.status(403).json({ error: 'Token inválido.' });
  }

  return next();
}

router.post('/webhook/birthhub360/outbound', validateBirthhub360Secret, async (req, res) => {
  const parsed = birthhub360OutboundPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    logger.warn('Birth Hub 360 webhook rejected: invalid payload', { issues: parsed.error.issues });
    return res
      .status(400)
      .json({ error: 'Payload inválido.', issues: parsed.error.issues.map((i) => i.message) });
  }

  try {
    const result = await voiceProspectingService.triggerOutboundCall(parsed.data);
    return res.status(200).json(result);
  } catch (error: any) {
    if (error instanceof ExternalAiConsentRequiredError) {
      logger.warn(
        'Birth Hub 360 webhook rejected: external AI consent is not granted for the configured tenant',
      );
      return res.status(403).json({
        error: 'Consentimento para processamento por provedor externo de IA é obrigatório.',
        code: 'AI_PROVIDER_CONSENT_REQUIRED',
      });
    }
    if (error instanceof IdempotencyCheckFailedError) {
      logger.error(
        'Birth Hub 360 webhook: idempotency check failed, rejecting to avoid a duplicate call',
        {
          error: error.message,
        },
      );
      return res
        .status(503)
        .json({ error: 'Não foi possível processar o webhook no momento. Tente novamente.' });
    }
    if (error instanceof BlandConfigurationError) {
      logger.error('Birth Hub 360 webhook: Bland AI integration is misconfigured', {
        error: error.message,
      });
      return res.status(503).json({ error: 'Integração com Bland AI não está configurada.' });
    }
    logger.error('Birth Hub 360 webhook: failed to process outbound call request', {
      error: error instanceof Error ? error.message : String(error),
    });
    return res.status(502).json({ error: 'Failed to process Birth Hub 360 webhook' });
  }
});

router.post('/webhooks/bland/:token', validateBlandCallbackToken, async (req, res) => {
  const parsed = blandCallResultSchema.safeParse(req.body);
  if (!parsed.success) {
    logger.warn('Bland AI callback rejected: invalid payload', { issues: parsed.error.issues });
    return res.status(400).json({ error: 'Payload inválido.' });
  }

  const data = parsed.data as typeof parsed.data & Record<string, unknown>;
  const callId = data.call_id;
  logger.info('Received Bland AI call result callback', {
    callId,
    status: data.status,
  });

  // There must never be a built-in credential or localhost destination in this production path.
  // Both values are external configuration and the callback fails closed when either is absent.
  const birthhubBaseUrl = (
    process.env.BIRTHHUB360_BASE_URL || process.env.ATLASGR_BASE_URL
  )?.trim();
  const webhookSecret = process.env.BIRTHHUB360_WEBHOOK_SECRET?.trim();
  if (!birthhubBaseUrl || !webhookSecret) {
    logger.error(
      'Bland AI callback cannot be forwarded: Birth Hub 360 destination or signing secret is missing',
      {
        callId,
        hasBaseUrl: Boolean(birthhubBaseUrl),
        hasSecret: Boolean(webhookSecret),
      },
    );
    return res
      .status(503)
      .json({ error: 'Integração de retorno com Birth Hub 360 não está configurada.' });
  }

  let processingState: Awaited<ReturnType<typeof beginBlandCallbackProcessing>>;
  try {
    processingState = await beginBlandCallbackProcessing(callId);
  } catch (error: any) {
    logger.error('Bland AI callback rejected because idempotency storage is unavailable', {
      callId,
      error: error instanceof Error ? error.message : String(error),
    });
    return res.status(503).json({ error: 'Não foi possível verificar idempotência do callback.' });
  }

  if (processingState === 'duplicate') {
    return res.status(200).json({ received: true, duplicate: true });
  }

  if (processingState === 'in_progress') {
    // Ask the provider to retry later instead of executing the same CRM side effect concurrently.
    return res.status(503).json({ error: 'Callback já está sendo processado. Tente novamente.' });
  }

  const variables = asRecord(data.variables);
  const forwardPayload = {
    call_id: callId,
    phone_number: asString(data.to) || asString(variables.phone_number),
    concatenated_transcript: asString(data.concatenated_transcript),
    summary: asString(data.summary),
    recording_url: asString(data.recording_url),
    call_length: asNumber(data.call_length),
    completed: asBoolean(data.completed, true),
  };

  // Persist the call result for audit/historical lookup before attempting to forward it to
  // Birth Hub 360, so a later forwarding failure doesn't also cost us the only record that Bland AI
  // reported this result at all (see
  // .agents/handoffs/onda-4/01-para-06-persistir-resultado-bland-pronto.md). Fire-and-forget on
  // purpose: this local bookkeeping must never fail or delay the response to Bland AI, but a
  // failure here is never swallowed silently either — it is always logged.
  // `organizationId` is best-effort only: `BIRTHHUB360_TENANT_ID` identifies the tenant at call *dispatch*
  // time, but that id is never sent to Bland AI as call metadata and never comes back in this
  // callback, so it cannot be verified against the actual call — see the `Birthub360CallResult`
  // model comment in prisma/schema.prisma for the full rationale.
  upsertBirthub360CallResult({
    callId,
    status: data.status ?? null,
    completed: forwardPayload.completed,
    callLength: forwardPayload.call_length || null,
    leadId: asString(variables.lead_id) || null,
    organizationId: process.env.BIRTHHUB360_TENANT_ID?.trim() || null,
  }).catch((error) => {
    logger.error('Failed to persist Birth Hub 360/Bland AI call result', {
      callId,
      error: error instanceof Error ? error.message : String(error),
    });
  });

  try {
    const response = await fetch(
      `${birthhubBaseUrl.replace(/\/$/, '')}/api/webhooks/voice-result`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-birthhub360-webhook-secret': webhookSecret,
          // Lets the receiving CRM make its own update idempotent even if this service crashes after
          // Birth Hub 360 accepts the request but before Redis is marked `done`.
          'x-idempotency-key': `bland-call-result:${callId}`,
        },
        body: JSON.stringify(forwardPayload),
        // Sem timeout, um CRM pendurado segurava a requisição do webhook e o
        // lock de processamento do callback indefinidamente.
        signal: AbortSignal.timeout(10_000),
      },
    );

    if (!response.ok) {
      throw new Error(`Birth Hub 360 voice-result returned HTTP ${response.status}`);
    }

    await completeBlandCallbackProcessing(callId);
    logger.info('Successfully forwarded voice call result to Birth Hub 360', { callId });
    return res.status(200).json({ received: true, duplicate: false });
  } catch (error: any) {
    try {
      await releaseBlandCallbackProcessing(callId);
    } catch (releaseError: any) {
      logger.error('Failed to release Bland callback processing lock after forwarding failure', {
        callId,
        error: releaseError instanceof Error ? releaseError.message : String(releaseError),
      });
    }

    logger.error('Failed to forward voice call result to Birth Hub 360 CRM', {
      callId,
      error: error instanceof Error ? error.message : String(error),
    });
    return res
      .status(502)
      .json({ error: 'Falha ao encaminhar resultado da chamada para Birth Hub 360.' });
  }
});

export default router;
