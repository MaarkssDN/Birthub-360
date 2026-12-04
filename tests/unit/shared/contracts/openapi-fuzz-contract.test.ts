import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

/**
 * Regressão do contrato OpenAPI apontado pelo job "API Schema Fuzz (Schemathesis)" do PR #567
 * (head 404667b3c4): respostas fora do schema (ST108), 400/404 não documentados (ST103), requests
 * válidos rejeitados (ST202) e inválidos aceitos (ST201/ST401). Cada caso abaixo é uma divergência
 * real entre docs/openapi.yaml e o handler — não um ajuste para silenciar o fuzzer.
 */
const doc = parse(readFileSync('docs/openapi.yaml', 'utf8')) as {
  paths: Record<string, Record<string, any>>;
  components: { schemas: Record<string, any>; responses: Record<string, any> };
};
const op = (path: string, method: string) => doc.paths[path][method];
const jsonBody = (path: string, method = 'post') =>
  op(path, method).requestBody.content['application/json'].schema;

describe('contrato OpenAPI × fuzz (PR #567)', () => {
  it('ST108: /auth/get-session documenta `null` e é pública', () => {
    const get = op('/auth/get-session', 'get');
    expect(get.security).toEqual([]);
    expect(doc.components.schemas.AuthSessionOrNull.nullable).toBe(true);
    expect(get.responses['200'].content['application/json'].schema.$ref).toBe(
      '#/components/schemas/AuthSessionOrNull',
    );
  });

  it('ST401: /auth/sign-out é pública e idempotente', () => {
    const post = op('/auth/sign-out', 'post');
    expect(post.security).toEqual([]);
    expect(post.responses['200'].content['application/json'].schema.required).toEqual(['success']);
  });

  it('ST108/ST202: erros do Better Auth usam `{message, code}` e a senha segue a política real', () => {
    const better = doc.components.responses.BetterAuthBadRequest.content['application/json'].schema;
    expect(better.$ref).toBe('#/components/schemas/BetterAuthError');
    const error = doc.components.schemas.BetterAuthError;
    expect(error.required).toEqual(['message']);
    expect(error.properties.code.enum).toBeUndefined();
    for (const path of ['/auth/sign-up/email', '/auth/sign-in/email']) {
      expect(op(path, 'post').responses['400'].$ref).toBe('#/components/responses/BetterAuthBadRequest');
    }
    // src/lib/auth.ts não define minPasswordLength → default do Better Auth (8..128).
    const password = doc.components.schemas.SignUpEmailRequest.properties.password;
    expect(password).toMatchObject({ type: 'string', minLength: 8, maxLength: 128 });
  });

  it('ST202: /auth/sso-discover exige `domain` ou `email` (o handler responde 400 sem ambos)', () => {
    const schema = jsonBody('/auth/sso-discover');
    expect(schema.anyOf).toEqual([{ required: ['domain'] }, { required: ['email'] }]);
    expect(schema.properties.domain.minLength).toBe(4);
  });

  it('ST202: consentimento LGPD das capturas públicas é literal `true` (z.literal(true))', () => {
    for (const path of ['/public/demo-leads', '/public/lead-capture']) {
      expect(jsonBody(path).properties.consent.enum).toEqual([true]);
    }
  });

  it('ST202/ST103: webhook de entrada do Bitrix exige auth.application_token e documenta 400/401/404', () => {
    const post = op('/integrations/bitrix/webhook/{connectionId}', 'post');
    const schema = post.requestBody.content['application/x-www-form-urlencoded'].schema;
    expect(schema.required).toEqual(['auth']);
    expect(schema.properties.auth.required).toEqual(['application_token']);
    expect(Object.keys(post.responses)).toEqual(expect.arrayContaining(['200', '400', '401', '404']));
  });

  it('ST201: /agent/swarm/learn não recebe corpo (userId/organizationId vêm da sessão)', () => {
    const post = op('/agent/swarm/learn', 'post');
    expect(post.requestBody).toBeUndefined();
    expect(post.responses['200'].content['application/json'].schema.properties.pendingApproval).toEqual({
      type: 'boolean',
    });
  });

  it('ST103: operações com validação Zod/param documentam 400 e o agendamento público documenta 404', () => {
    const with400 = [
      '/access-requests/grants/{grantId}/revoke',
      '/access-requests/{id}/approve',
      '/access-requests/{id}/deny',
      '/agent-builder/proposals/{id}/approve',
      '/agent-builder/proposals/{id}/reject',
      '/agent-bus/{id}/complete',
      '/agent-bus/{id}/fail',
      '/agent/tts',
      '/commercial-intelligence/predictive/rebalance/approvals',
      ...[
        'bitrix-guardian',
        'churn-retention',
        'contract-signature',
        'coordinator-commercial',
        'executive-director',
        'ldr-intelligence',
        'manager-commercial',
        'revenue-intelligence',
      ].map((name) => `/agent/commercial-cell/${name}/run`),
    ];
    for (const path of with400) {
      expect(op(path, 'post').responses['400'], path).toBeDefined();
    }
    expect(op('/calendar/book/{slug}', 'get').responses['404']).toBeDefined();
    expect(op('/calendar/book/{slug}', 'post').responses['404']).toBeDefined();
  });
});
