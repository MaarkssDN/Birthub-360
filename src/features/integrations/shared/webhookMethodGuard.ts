import type { NextFunction, Request, Response } from 'express';

/**
 * Webhooks de entrada só aceitam POST. Sem isto, TRACE/PUT/GET... no mesmo caminho caíam no
 * `authenticateToken` das rotas autenticadas do mesmo prefixo e respondiam 401 "Autenticação
 * necessária" em vez de 405 (Schemathesis ST204). Montar DEPOIS de `router.post(...)`: o POST segue
 * para o handler (que valida a assinatura); OPTIONS passa adiante (preflight CORS).
 */
export function webhookPostOnly(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'POST' || req.method === 'OPTIONS') {
    next();
    return;
  }
  res.setHeader('Allow', 'POST, OPTIONS');
  res.status(405).json({ success: false, error: 'Método não permitido.' });
}
