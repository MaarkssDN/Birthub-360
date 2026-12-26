/**
 * Endpoint autenticado de comandos de voz CRM (wiring de produção).
 * Squad 60 — Tito. Montado em /api/voice-commands com authenticateToken +
 * requireTenant (src/bootstrap/routes.ts). O ator vem SEMPRE da sessão
 * (req.user); organizationId/userId do corpo são ignorados pelo adapter.
 */
import { type Request, type Response, Router } from 'express';
import { getProductionVoiceCommandAdapter, type SttVoiceCommandResult } from './stt-adapter.js';

type Adapter = ReturnType<typeof getProductionVoiceCommandAdapter>;

function statusCode(result: SttVoiceCommandResult): number {
  switch (result.status) {
    case 'executed':
    case 'needs_confirmation':
    case 'confirmation_cancelled':
      return 200;
    case 'actor_unauthenticated':
      return 401;
    case 'denied':
    case 'confirmation_denied':
      return 403;
    case 'confirmation_expired':
      return 410;
    case 'executor_not_bound':
      return 501;
    case 'failed':
      return 422;
    default:
      return 400;
  }
}

export function createVoiceCommandHandlers(adapter: Adapter) {
  async function handleCommand(req: Request, res: Response): Promise<void> {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawTranscript = body.stt ?? body.transcript;
    const transcriptText =
      typeof rawTranscript === 'string'
        ? rawTranscript
        : typeof (rawTranscript as { transcript?: unknown })?.transcript === 'string'
          ? ((rawTranscript as { transcript: string }).transcript as string)
          : '';
    if (transcriptText.length > 2_000) {
      res.status(400).json({
        status: 'transcript_too_long',
        reason: 'Transcrição excede 2000 caracteres; comando não executado.',
      });
      return;
    }
    const commandId =
      typeof body.commandId === 'string' && body.commandId.length <= 128
        ? body.commandId
        : undefined;
    const result = await adapter.handleTranscript({
      stt: body.stt ?? body.transcript,
      session: (req as Request & { user?: unknown }).user,
      commandId,
    });
    const code = statusCode(result);
    res
      .status(code)
      .json(
        code >= 400
          ? { success: false, error: result.reason ?? 'Comando inválido', ...result }
          : result,
      );
  }

  async function handleConfirmation(req: Request, res: Response): Promise<void> {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (
      typeof body.confirmationId !== 'string' ||
      (body.decision !== 'confirm' && body.decision !== 'cancel')
    ) {
      res.status(400).json({
        success: false,
        error: 'Informe confirmationId e decision',
        status: 'invalid_confirmation',
        reason: "Informe confirmationId e decision ('confirm' | 'cancel').",
      });
      return;
    }
    const result = await adapter.handleConfirmationDecision({
      confirmationId: body.confirmationId,
      decision: body.decision,
      session: (req as Request & { user?: unknown }).user,
    });
    const code = statusCode(result);
    res
      .status(code)
      .json(
        code >= 400
          ? { success: false, error: result.reason ?? 'Comando inválido', ...result }
          : result,
      );
  }

  return { handleCommand, handleConfirmation };
}

export function createVoiceCommandRoutes(adapter: Adapter = getProductionVoiceCommandAdapter()) {
  const router = Router();
  const handlers = createVoiceCommandHandlers(adapter);
  router.post('/', handlers.handleCommand);
  router.post('/confirm', handlers.handleConfirmation);
  return router;
}

export const voiceCommandRoutes = createVoiceCommandRoutes();
