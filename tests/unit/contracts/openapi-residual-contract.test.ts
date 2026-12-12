// @vitest-environment node
/**
 * Contrato × comportamento real (resíduo do fuzz do PR #567): divergências entre docs/openapi.yaml e
 * os handlers que ainda existiam na main.
 * - /agent/swarm/learn: o handler (agent.routes.ts) lê userId/organizationId da sessão, nunca do body.
 * - webhook de entrada do Bitrix (bitrix.webhook.ts): timestamp anti-replay, auth.application_token
 *   obrigatório (ausente → 401) e 404 genérico para conexão inexistente/desabilitada.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Op = {
  requestBody?: { content: Record<string, { schema: any }> };
  parameters?: Array<{ name: string; in: string; required?: boolean }>;
  responses: Record<string, any>;
};
const doc = parse(readFileSync('docs/openapi.yaml', 'utf8')) as { paths: Record<string, Record<string, Op>> };

describe('contrato OpenAPI residual', () => {
  it('/agent/swarm/learn não aceita tenant/usuário no corpo e documenta pendingApproval', () => {
    const post = doc.paths['/agent/swarm/learn'].post;
    expect(post.requestBody).toBeUndefined();
    const schema = post.responses['200'].content['application/json'].schema;
    expect(schema.properties.pendingApproval).toEqual({ type: 'boolean' });
  });

  it('webhook Bitrix documenta timestamp, application_token obrigatório e 404', () => {
    const post = doc.paths['/integrations/bitrix/webhook/{connectionId}'].post;
    expect(post.parameters).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'x-bitrix-timestamp', in: 'header', required: false })]),
    );
    const schema = post.requestBody!.content['application/x-www-form-urlencoded'].schema;
    expect(schema.required).toEqual(['auth']);
    expect(schema.properties.auth.required).toEqual(['application_token']);
    expect(Object.keys(post.responses)).toEqual(expect.arrayContaining(['200', '400', '401', '404']));
  });
});
