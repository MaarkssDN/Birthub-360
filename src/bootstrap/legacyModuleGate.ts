import type { RequestHandler } from 'express';

/** Keep legacy adapters closed until their identity and data isolation are migrated. */
export function unavailableLegacyModule(
  module: 'voice-hub' | 'dialer-3cx', // 'outbound' removido em 2026-12-06 (D-22)
): RequestHandler {
  return (_req, res) => {
    res.status(503).json({
      success: false,
      code: 'MODULE_NOT_READY',
      module,
      error: 'Módulo indisponível: integração segura por organização ainda não concluída.',
    });
  };
}
