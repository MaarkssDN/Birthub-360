import type { Request } from 'express';

/**
 * Corpo bruto de um webhook montado com `express.raw()` antes do `express.json()` global.
 *
 * Requisição sem corpo nem Content-Type (ex.: `curl -X POST` puro) não é processada pelo
 * body-parser: `req.body` fica `undefined` (Express 5) ou `{}`. Isso NÃO é erro de montagem da
 * rota — é um chamador sem payload — e deve cair na verificação de assinatura (que falha, 401),
 * não virar 500. Só um `req.body` não-vazio que não seja Buffer indica rota montada depois do
 * parser JSON (devolve `null` para o handler tratar como configuração inválida).
 */
export function readRawWebhookBody(req: Request): Buffer | null {
  const body: unknown = req.body;
  if (Buffer.isBuffer(body)) return body;
  if (body === undefined || body === null) return Buffer.alloc(0);
  if (typeof body === 'object' && Object.keys(body as object).length === 0) return Buffer.alloc(0);
  return null;
}
